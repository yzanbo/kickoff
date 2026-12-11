// API のテスト: 1 件の画面のボタンで頼む（頼み方の既定・変える・既定に戻す・断る、新しいチャットで始める: 最初の作業の前に直につなぐ・
// 最初の作業の文脈にタスク・待ちは中へ・確認待ち・完了・取消は 409・新しいワークツリー・いまあるワークツリーで動かす・共通のワークツリーは 409、
// チャットのルートの task_number・ブランチの名前の案）。共通の準備は testing/testServer.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { DEFAULT_TASK_PROMPTS, TASK_PROMPT_KINDS, type TaskPrompt, type TaskPromptKind } from "@shared/tasks/prompts";
import { TASK_TEXT_MAX, type TaskEventDetail } from "@shared/tasks/types";
import type { FeatureName } from "@/foundation/core/feature";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { untilIdle } from "@/features/chat/core/testing";
import { errorOf, setup } from "@/app/core/testing/testServer";

function setupStart(features: readonly FeatureName[] = ["tasks"]) {
  const t = setup({ features });
  const projectId = t.project.id;
  const events: BusEvent[] = [];
  t.bus.subscribe((e) => events.push(e));
  const create = async (name: string, project = projectId) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId: project }, body: { name } })).body.task.number as number;
  /** ステップを 1 つ足して実行待ちにする */
  const confirm = async (number: number) => {
    await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number }, body: { text: "作る" } });
    await t.api("POST /api/projects/:projectId/tasks/:number/confirm", { params: { projectId, number } });
  };
  const prompts = async () => (await t.api("GET /api/projects/:projectId/task-prompts", { params: { projectId } })).body;
  const newChat = (number: number, body: { text: string; new_worktree_branch?: string; worktree_path?: string }, project = projectId) =>
    t.api("POST /api/projects/:projectId/tasks/:number/new-chat", { params: { projectId: project, number }, body });
  return { ...t, projectId, events, create, confirm, prompts, newChat };
}

/** 既定の頼み方（種類ごと） */
const defaults = (): TaskPrompt[] => TASK_PROMPT_KINDS.map((kind) => ({ kind, text: DEFAULT_TASK_PROMPTS[kind], custom: false }));

test("頼み方: 変えていなければ既定。変えると前後の空白を除いて覚え、知らせる。null・空で既定に戻す。知らない種類・長すぎる文は 400", async () => {
  const { api, call, projectId, events, prompts } = setupStart();
  assert.deepEqual(await prompts(), defaults());

  const set = (kind: TaskPromptKind, text: string | null) => api("PUT /api/projects/:projectId/task-prompts/:kind", { params: { projectId, kind }, body: { text } });
  const changed = await set("execute", "  {番号} を進めて  ");
  assert.equal(changed.status, 200);
  const expected = defaults().map((p) => (p.kind === "execute" ? { kind: p.kind, text: "{番号} を進めて", custom: true } : p));
  assert.deepEqual(changed.body, expected);
  assert.deepEqual(await prompts(), expected);
  assert.deepEqual(events.filter((e) => e.type === "task_prompts").at(-1), { type: "task_prompts", project_id: projectId, prompts: expected });

  assert.deepEqual((await set("execute", "   ")).body, defaults());
  await set("research", "調べて");
  assert.deepEqual((await set("research", null)).body, defaults());

  assert.equal((await call("PUT", `/api/projects/${projectId}/task-prompts/plan`, { text: "x" })).status, 400);
  assert.equal((await set("continue", "あ".repeat(TASK_TEXT_MAX + 1))).status, 400);
  assert.deepEqual(await prompts(), defaults());
});

test("新しいチャットで頼む: 最初の作業の前に直につなぎ（最初の作業の文脈にタスクが入る）、実行待ちなら実行中へ移す。記録はどちらも人", async () => {
  const { api, call, provider, projectId, create, confirm, newChat } = setupStart();
  const n = await create("設計");
  await confirm(n);

  const res = await newChat(n, { text: "  実行して  " });
  assert.equal(res.status, 201);
  const { chat, detail } = res.body;
  assert.deepEqual([chat.task?.number, chat.task?.link, chat.worktree_path], [n, "direct", null]);
  assert.equal(detail.task.state, "running");
  assert.deepEqual(
    detail.chats.map((c) => c.id),
    [chat.id],
  );
  const records = detail.events.filter((e) => e.detail.kind === "chat_linked" || e.detail.kind === "state").map((e): [string, TaskEventDetail] => [e.actor, e.detail]);
  assert.deepEqual(records.slice(-2), [
    ["user", { kind: "chat_linked", chat_id: chat.id, title: "実行して" }],
    ["user", { kind: "state", from: "ready", to: "running", reason: null }],
  ]);

  await untilIdle({ call }, chat.id);
  assert.equal(provider.prompts.at(-1), "実行して");
  assert.match(provider.lastTurnContext ?? "", /Kickoff のタスク「0001 設計」/);
  assert.match(provider.lastTurnContext ?? "", /- 状態: 実行中/);
  assert.equal((await api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number: n } })).body.task.state, "running");
});

test("新しいチャットで頼む: 検討中・実行中は状態を変えない。完了・取消は 409、空の文は 400、ないタスクは 404", async () => {
  const { api, projectId, create, confirm, newChat } = setupStart();
  const n = await create("設計");
  const considering = await newChat(n, { text: "調べて" });
  assert.equal(considering.status, 201);
  assert.equal(considering.body.detail.task.state, "considering");

  await confirm(n);
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "running" } });
  const running = await newChat(n, { text: "続けて" });
  assert.equal(running.body.detail.task.state, "running");
  assert.equal(running.body.detail.chats.length, 2);

  assert.equal((await newChat(n, { text: "   " })).status, 400);
  assert.equal((await newChat(99, { text: "x" })).status, 404);
  // レビュー待ちで頼むと、最初の作業の前にレビュー中へ（人の移り方）。確認待ちには頼めない
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "review_waiting" } });
  const review = await newChat(n, { text: "レビューして" });
  assert.equal(review.status, 201);
  assert.equal(review.body.detail.task.state, "reviewing");
  const moved = review.body.detail.events.filter((e) => e.detail.kind === "state").at(-1);
  assert.deepEqual([moved?.actor, moved?.detail], ["user", { kind: "state", from: "review_waiting", to: "reviewing", reason: null }]);
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "confirming" } });
  assert.match(errorOf(await newChat(n, { text: "x" })), /確認待ちのタスクには頼めません/);
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "done" } });
  const done = await newChat(n, { text: "x" });
  assert.equal(done.status, 409);
  assert.match(errorOf(done), /完了のタスクには頼めません/);
  const m = await create("取りやめ");
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: m }, body: { state: "cancelled", cancel_reason: "要らない" } });
  assert.match(errorOf(await newChat(m, { text: "x" })), /取消のタスクには頼めません/);
});

test("新しいチャットで頼む: ブランチを書けば本体のいまのコミットからワークツリーを作ってそこで動かす。共通のプロジェクトは 409", async () => {
  const { call, store, provider, project, create, newChat } = setupStart(["tasks", "worktrees"]);
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const n = await create("設計");
  const res = await newChat(n, { text: "作って", new_worktree_branch: "task/0001" });
  assert.equal(res.status, 201);
  const wt = res.body.chat.worktree_path;
  assert.ok(wt && fs.existsSync(wt));
  assert.equal(res.body.chat.task?.link, "direct");
  await untilIdle({ call }, res.body.chat.id);
  assert.equal(provider.lastCwd, wt);

  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const c = await create("共通の作業", common.id);
  const refused = await newChat(c, { text: "x", new_worktree_branch: "task/c" }, common.id);
  assert.equal(refused.status, 409);
  assert.match(errorOf(refused), /共通は Git で管理しないので、ワークツリーのチャットは作れません/);
});

test("新しいチャットで頼む: いまあるワークツリーのフォルダを書けば、そこで動かす（レビューを実行したワークツリーで）。ほかのフォルダ・新しいワークツリーと一緒は 400", async () => {
  const { api, call, provider, project, projectId, create, confirm, newChat } = setupStart(["tasks", "worktrees"]);
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const n = await create("設計");
  await confirm(n);
  const ran = await newChat(n, { text: "実行して", new_worktree_branch: "task/0001" });
  const wt = ran.body.chat.worktree_path;
  assert.ok(wt);
  await untilIdle({ call }, ran.body.chat.id);

  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "review_waiting" } });
  const review = await newChat(n, { text: "レビューして", worktree_path: wt });
  assert.equal(review.status, 201);
  assert.equal(review.body.chat.worktree_path, wt);
  assert.equal(review.body.detail.task.state, "reviewing");
  await untilIdle({ call }, review.body.chat.id);
  assert.equal(provider.lastCwd, wt);

  const other = await newChat(n, { text: "x", worktree_path: tempDir() });
  assert.equal(other.status, 400);
  assert.match(errorOf(other), /このプロジェクトのワークツリーではありません/);
  assert.equal((await newChat(n, { text: "x", worktree_path: wt, new_worktree_branch: "task/x" })).status, 400);
});

test("チャットを作るときの task_number: 最初の作業の前に人が直につなぎ（文脈にタスクが入る）、状態は変えない。ないタスクは作る前に 404", async () => {
  const { api, call, provider, projectId, create, confirm } = setupStart();
  const n = await create("設計");
  await confirm(n);
  const before = (await api("GET /api/projects/:projectId/chats", { params: { projectId } })).body.length;
  const made = await api("POST /api/projects/:projectId/chats", { params: { projectId }, body: { text: "相談", task_number: n } });
  assert.equal(made.status, 201);
  assert.deepEqual([made.body.task?.number, made.body.task?.link], [n, "direct"]);
  await untilIdle({ call }, made.body.id);
  assert.match(provider.lastTurnContext ?? "", /Kickoff のタスク「0001 設計」/);
  const detail = (await api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number: n } })).body;
  // 「＋」の新しいチャットは頼むボタンではないので、実行待ちのまま
  assert.equal(detail.task.state, "ready");
  const linked = detail.events.filter((e) => e.detail.kind === "chat_linked").at(-1);
  assert.deepEqual([linked?.actor, linked?.detail], ["user", { kind: "chat_linked", chat_id: made.body.id, title: "相談" }]);

  const missing = await api("POST /api/projects/:projectId/chats", { params: { projectId }, body: { text: "x", task_number: 99 } });
  assert.equal(missing.status, 404);
  assert.equal((await api("GET /api/projects/:projectId/chats", { params: { projectId } })).body.length, before + 1);
  assert.equal((await api("POST /api/projects/:projectId/chats", { params: { projectId }, body: { text: "x", task_number: 0 } })).status, 400);
});

test("ブランチの名前の案: タスクの名前と .md の頭を軽い AI に 1 回だけ聞き、task/0001-<英語の短い名前> に整える。作れない・聞けない・聞けない AI は 400、ないタスクは 404", async () => {
  const { api, call, provider, noteFake, project, projectId, create } = setupStart();
  const n = await create("チャットとタスク");
  fs.writeFileSync(path.join(noteFake.defaultDir, project.name, "タスク", "0001_チャットとタスク", "チャットとタスク.md"), "# 仕様\n新しいチャットをタスクにつなぐ\n");
  const ask = (provider_: "claude" | "codex" = "claude", number = n) => api("POST /api/projects/:projectId/tasks/:number/branch-name", { params: { projectId, number }, body: { provider: provider_ } });

  provider.askReply = "`Link New Chats`\n説明";
  const res = await ask();
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { branch: "task/0001-link-new-chats" });
  const asked = provider.asked.at(-1);
  assert.match(asked?.prompt ?? "", /Git のブランチの名前/);
  assert.match(asked?.prompt ?? "", /タスク「チャットとタスク」\n\n# 仕様\n新しいチャットをタスクにつなぐ/);
  // 軽い AI（チャットの名前と同じく既定のモデル）
  assert.equal(asked?.model, undefined);

  provider.askReply = "ブランチ";
  assert.match(errorOf(await ask()), /AI の答えからブランチの名前を作れませんでした/);
  provider.askReply = () => {
    throw new Error("使用枠の上限です");
  };
  const failed = await ask();
  assert.equal(failed.status, 400);
  assert.match(errorOf(failed), /使用枠の上限です/);
  assert.equal((await ask("claude", 99)).status, 404);
  assert.equal((await call("POST", `/api/projects/${projectId}/tasks/${n}/branch-name`, { provider: "x" })).status, 400);
  Object.assign(provider, { ask: undefined });
  assert.match(errorOf(await ask("codex")), /この AI にはブランチの名前を聞けません/);
});
