// API のテスト: 1 件の画面の頼むボタンで頼む（頼み方の既定・変える・既定に戻す・断る、新しいチャットで始める: 最初の作業の前に直につなぐ・
// 最初の作業の文脈にタスク・ボタンの移す先へ移す・そのボタンのない状態は 409・新しいワークツリー・いまあるワークツリーで動かす・共通のワークツリーは 409、
// チャットのルートの task_number・ブランチの名前の案）。ボタンごとの移し方は routes.startButtons.test.ts。共通の準備は testing/testServer.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { DEFAULT_TASK_PROMPTS, TASK_PROMPT_KINDS, type TaskPrompt, type TaskPromptKind } from "@shared/tasks/prompts";
import type { ProviderId } from "@shared/settings/types";
import type { TaskEventDetail } from "@shared/tasks/history";
import { TASK_TEXT_MAX, type NewTaskChatBody } from "@shared/tasks/types";
import type { FeatureName } from "@/foundation/core/feature";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { untilIdle, untilPlaced } from "@/features/chat/core/testing";
import { errorOf, setup } from "@/app/core/testing/testServer";

function setupStart(features: readonly FeatureName[] = ["tasks"]) {
  const t = setup({ features });
  const projectId = t.project.id;
  const events: BusEvent[] = [];
  t.bus.subscribe((e) => events.push(e));
  const create = async (name: string, project = projectId) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId: project }, body: { name } })).body.task.number as number;
  /** ステップを 1 つ足して実装待ちにする */
  const confirm = async (number: number) => {
    await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params: { projectId, number }, body: { text: "作る" } });
    await t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body: { state: "impl_waiting", via: "menu" } });
  };
  const prompts = async () => (await t.api("GET /api/projects/:projectId/task-prompts", { params: { projectId } })).body;
  const newChat = (number: number, body: NewTaskChatBody | Record<string, unknown>, project = projectId) =>
    t.api("POST /api/projects/:projectId/tasks/:number/new-chat", { params: { projectId: project, number }, body: body as NewTaskChatBody });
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
  await set("spec_review", "仕様を見て");
  assert.deepEqual((await set("spec_review", null)).body, defaults());

  assert.equal((await call("PUT", `/api/projects/${projectId}/task-prompts/plan`, { text: "x" })).status, 400);
  // なくした「調べる」も知らない種類
  assert.equal((await call("PUT", `/api/projects/${projectId}/task-prompts/research`, { text: "x" })).status, 400);
  assert.equal((await set("continue", "あ".repeat(TASK_TEXT_MAX + 1))).status, 400);
  assert.deepEqual(await prompts(), defaults());
});

test("新しいチャットで頼む: 最初の作業の前に直につなぎ（最初の作業の文脈にタスクが入る）、実装待ちの［実行する］なら実装ステップ作成へ移す。記録はどちらも人", async () => {
  const { api, call, provider, projectId, create, confirm, newChat } = setupStart();
  const n = await create("設計");
  await confirm(n);

  const res = await newChat(n, { text: "  実行して  ", kind: "execute" });
  assert.equal(res.status, 201);
  const { chat, detail } = res.body;
  assert.deepEqual([chat.task?.number, chat.task?.link, chat.worktree_path], [n, "direct", null]);
  assert.equal(detail.task.state, "impl_step_writing");
  assert.deepEqual(
    detail.chats.map((c) => c.id),
    [chat.id],
  );
  const records = detail.events.filter((e) => e.detail.kind === "chat_linked" || e.detail.kind === "state").map((e): [string, TaskEventDetail] => [e.actor, e.detail]);
  assert.deepEqual(records.slice(-2), [
    ["user", { kind: "chat_linked", chat_id: chat.id, title: "実行して" }],
    ["user", { kind: "state", from: "impl_waiting", to: "impl_step_writing", reason: null }],
  ]);

  await untilIdle({ call }, chat.id);
  assert.equal(provider.prompts.at(-1), "実行して");
  assert.match(provider.lastTurnContext ?? "", /Kickoff のタスク「0001 設計」/);
  assert.match(provider.lastTurnContext ?? "", /- 状態: 実装ステップ作成/);
  assert.equal((await api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number: n } })).body.task.state, "impl_step_writing");
});

test("新しいチャットで頼む: ボタンの移す先へ移す（［仕様レビュー開始］は仕様レビュー中へ・回も始まる）。［続ける］は移さない。そのボタンのない状態・種類なしは断る", async () => {
  const { api, call, projectId, create, confirm, newChat } = setupStart();
  const spec = await create("仕様");
  // 押したボタンがいまの状態になければ断る（画面の古い状態で押したときに、別の作業を始めないため）
  assert.match(errorOf(await newChat(spec, { text: "x", kind: "execute" })), /仕様作成のタスクには「実行する」で頼めません/);
  const reviewing = await newChat(spec, { text: "仕様を見て", kind: "spec_review" });
  assert.equal(reviewing.status, 201);
  // 送信待ちに入らずに AI が始めるので、回もここで始まる
  assert.deepEqual([reviewing.body.detail.task.state, reviewing.body.detail.task.review_started], ["spec_reviewing", true]);
  const specMoved = reviewing.body.detail.events.filter((e) => e.detail.kind === "state").at(-1);
  assert.deepEqual([specMoved?.actor, specMoved?.detail], ["user", { kind: "state", from: "spec_writing", to: "spec_reviewing", reason: null }]);

  const n = await create("設計");
  await confirm(n);
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "implementing", via: "start" } });
  const running = await newChat(n, { text: "続けて", kind: "continue" });
  assert.equal(running.body.detail.task.state, "implementing");
  assert.equal(running.body.detail.chats.length, 1);
  // 頼んだチャットが作業を頼まれたチャットになり、作業しているあいだは人が移せない（ロック）ので、終わるのを待つ
  assert.equal(running.body.detail.task.worker_chat_id, running.body.chat.id);
  await untilIdle({ call }, running.body.chat.id);

  assert.equal((await newChat(n, { text: "   ", kind: "continue" })).status, 400);
  assert.equal((await newChat(n, { text: "x" })).status, 400);
  assert.equal((await newChat(99, { text: "x", kind: "continue" })).status, 404);
  // 実装後レビュー待ちで頼むと、最初の作業の前に実装後レビュー中へ（人の移り方）。実装後レビュー確認のボタンは直すボタンだけ
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_review_waiting", via: "menu" } });
  const review = await newChat(n, { text: "レビューして", kind: "review" });
  assert.equal(review.status, 201);
  assert.equal(review.body.detail.task.state, "impl_reviewing");
  const moved = review.body.detail.events.filter((e) => e.detail.kind === "state").at(-1);
  assert.deepEqual([moved?.actor, moved?.detail], ["user", { kind: "state", from: "impl_review_waiting", to: "impl_reviewing", reason: null }]);
  await untilIdle({ call }, review.body.chat.id);
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_review_checking", via: "menu" } });
  assert.match(errorOf(await newChat(n, { text: "x", kind: "review" })), /実装後レビュー確認のタスクには「実装後レビューを頼む」で頼めません/);
  // 実装後レビュー修正済み（指摘を直したあと）で頼むと、再レビューとして実装後レビュー中へ
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_review_fixed", via: "menu" } });
  const againRes = await newChat(n, { text: "再レビューして", kind: "review" });
  const again = againRes.body.detail;
  // 頼んで送った（beforeRun）ときに回が始まる。レビュー中からは、終えて確認にするか中断して戻すだけなので、終えてから完了確認にする
  assert.deepEqual([again.task.state, again.task.review_started], ["impl_reviewing", true]);
  await untilIdle({ call }, againRes.body.chat.id);
  assert.equal((await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "done_checking", via: "menu" } })).status, 400);
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_review_checking", via: "menu" } });
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "done_checking", via: "menu" } });
  const done = await newChat(n, { text: "x", kind: "continue" });
  assert.equal(done.status, 409);
  assert.match(errorOf(done), /完了確認のタスクには「続ける」で頼めません/);
  const m = await create("取りやめ");
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: m }, body: { state: "cancelled", via: "menu", cancel_reason: "要らない" } });
  assert.match(errorOf(await newChat(m, { text: "x", kind: "spec_review" })), /取消のタスクには「仕様レビュー開始」で頼めません/);
});

test("新しいチャットで頼む: ブランチを書けば本体のいまのコミットからワークツリーを作ってそこで動かす。共通のプロジェクトは 409", async () => {
  const { call, store, provider, project, create, confirm, newChat } = setupStart(["tasks", "worktrees"]);
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const n = await create("設計");
  await confirm(n);
  const res = await newChat(n, { text: "作って", kind: "execute", new_worktree_branch: "task/0001" });
  assert.equal(res.status, 201);
  // 用意を待たずに返る（チャットはもうあり、タスクにつながっている）
  assert.deepEqual([res.body.chat.worktree_path, res.body.chat.task?.link, res.body.detail.task.state], [null, "direct", "impl_step_writing"]);
  const wt = await untilPlaced({ call }, res.body.chat.id);
  assert.ok(fs.existsSync(wt));
  assert.equal(provider.lastCwd, wt);

  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const c = await create("共通の作業", common.id);
  const refused = await newChat(c, { text: "x", kind: "spec_review", new_worktree_branch: "task/c" }, common.id);
  assert.equal(refused.status, 409);
  assert.match(errorOf(refused), /共通は Git で管理しないので、ワークツリーのチャットは作れません/);
});

test("新しいチャットで頼む: いまあるワークツリーのフォルダを書けば、そこで動かす（レビューを実行したワークツリーで）。ほかのフォルダ・新しいワークツリーと一緒は 400", async () => {
  const { api, call, provider, project, projectId, create, confirm, newChat } = setupStart(["tasks", "worktrees"]);
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  const n = await create("設計");
  await confirm(n);
  const ran = await newChat(n, { text: "実行して", kind: "execute", new_worktree_branch: "task/0001" });
  const wt = await untilPlaced({ call }, ran.body.chat.id);

  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_review_waiting", via: "menu" } });
  const review = await newChat(n, { text: "レビューして", kind: "review", worktree_path: wt });
  assert.equal(review.status, 201);
  assert.equal(review.body.chat.worktree_path, wt);
  assert.equal(review.body.detail.task.state, "impl_reviewing");
  await untilIdle({ call }, review.body.chat.id);
  assert.equal(provider.lastCwd, wt);

  const other = await newChat(n, { text: "x", kind: "review", worktree_path: tempDir() });
  assert.equal(other.status, 400);
  assert.match(errorOf(other), /このプロジェクトのワークツリーではありません/);
  assert.equal((await newChat(n, { text: "x", kind: "review", worktree_path: wt, new_worktree_branch: "task/x" })).status, 400);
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
  // 「＋」の新しいチャットは頼むボタンではないので、実装待ちのまま
  assert.equal(detail.task.state, "impl_waiting");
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
  fs.writeFileSync(path.join(noteFake.defaultDir, project.name, "_tasks", "0001_チャットとタスク", "_spec", "チャットとタスク.md"), "# 仕様\n新しいチャットをタスクにつなぐ\n");
  const ask = (provider_: "claude" | "codex" = "claude", number = n) => api("POST /api/projects/:projectId/tasks/:number/branch-name", { params: { projectId, number }, body: { provider: provider_ } });

  provider.askReply = "`task/Link New Chats`\n説明";
  const res = await ask();
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { branch: "task/0001-link-new-chats", prefix: "task/", suffix: "0001-link-new-chats" });
  const asked = provider.asked.at(-1);
  assert.match(asked?.prompt ?? "", /Git のブランチ名/);
  assert.match(asked?.prompt ?? "", /タスク「チャットとタスク」\n\n# 仕様\n新しいチャットをタスクにつなぐ/);
  // 1 プッシュ時はモデル・推論の深さを上書きしない（プロバイダー既定の軽量モデル）
  assert.equal(asked?.model, undefined);
  assert.equal(asked?.modelId, undefined);
  assert.equal(asked?.effort, undefined);

  // 「タスクの名前.md」がなければ、新しい文書（HTML なら画面に見える文だけ）を渡す
  const specDir = path.join(noteFake.defaultDir, project.name, "_tasks", "0001_チャットとタスク", "_spec");
  fs.renameSync(path.join(specDir, "チャットとタスク.md"), path.join(specDir, "前の案.txt"));
  fs.writeFileSync(path.join(specDir, "画面.html"), `<html><head><title>題</title><style>${"p{margin:0}".repeat(300)}</style></head><body><h1>画面の仕様</h1><p>枠を足す</p></body></html>`);
  assert.equal((await ask()).status, 200);
  assert.match(provider.asked.at(-1)?.prompt ?? "", /タスク「チャットとタスク」\n\n画面の仕様 枠を足す/);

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

test("実装作業場所: 実行する（実装ステップ作成へ移すとき）・続ける・PATCH で記録しワークツリー消失を検証する。未記録の過去タスクは補完規則で判定する", async () => {
  const { api, call, store, project, projectId, create, confirm, newChat } = setupStart(["tasks", "worktrees"]);
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });

  // 1. 新規ワークツリーで実行開始すると recorded: true の worktree が保存され、レビュー開始しても上書きされない
  const n1 = await create("WT実装");
  await confirm(n1);
  const ran = await newChat(n1, { text: "実行して", kind: "execute", new_worktree_branch: "task/0001-wt" });
  // 作業場所は、移って送るときに記録する（用意の間は、本体と記録しない）
  assert.equal(ran.body.detail.impl_workplace.recorded, false);
  const wt1 = await untilPlaced({ call }, ran.body.chat.id);
  assert.deepEqual((await api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number: n1 } })).body.impl_workplace, { kind: "worktree", worktree_path: wt1, branch: "task/0001-wt", recorded: true });
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n1 }, body: { state: "impl_review_waiting", via: "menu" } });
  const rev = await newChat(n1, { text: "実装したワークツリーでレビュー", kind: "review", worktree_path: wt1 });
  assert.equal(rev.status, 201);
  assert.deepEqual(rev.body.detail.impl_workplace, { kind: "worktree", worktree_path: wt1, branch: "task/0001-wt", recorded: true });
  await untilIdle({ call }, rev.body.chat.id);

  // ワークツリーフォルダが消えて prunable になると利用不可（missing_worktree）になる
  fs.rmSync(wt1, { recursive: true, force: true });
  const gone = (await api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number: n1 } })).body;
  assert.deepEqual(gone.impl_workplace, { kind: "unavailable", reason: "missing_worktree", worktree_path: wt1, recorded: true });

  // 2. 本体実行 + PATCH impl_workplace 更新
  const n2 = await create("本体実装");
  await confirm(n2);
  const patchRun = await api("PATCH /api/projects/:projectId/tasks/:number", {
    params: { projectId, number: n2 },
    body: { state: "implementing", via: "start", impl_workplace: { kind: "main", worktree_path: null } },
  });
  assert.deepEqual(patchRun.body.impl_workplace, { kind: "main", recorded: true });

  // 3. 未記録の過去タスク（impl_workplace_kind = null）の補完
  const n3 = await create("過去WTアーカイブ");
  const cWt = await newChat(n3, { text: "昔WT", kind: "spec_review", new_worktree_branch: "task/0003-legacy" });
  const legacy = await untilPlaced({ call }, cWt.body.chat.id);
  await api("PATCH /api/chats/:chatId", { params: { chatId: cWt.body.chat.id }, body: { archived: true } });
  store.db.prepare("UPDATE tasks SET impl_workplace_kind = NULL, impl_worktree_path = NULL WHERE project_id = ? AND number = ?").run(projectId, n3);
  const d3 = (await api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number: n3 } })).body;
  assert.deepEqual(d3.impl_workplace, { kind: "worktree", worktree_path: legacy, branch: "task/0003-legacy", recorded: false });

  // 直結 0 件・未記録の過去タスクは判定不能
  const n4 = await create("直結なし");
  const d4 = (await api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number: n4 } })).body;
  assert.deepEqual(d4.impl_workplace, { kind: "unavailable", reason: "unknown", worktree_path: null, recorded: false });

  // 片付け印（finished_worktree_branch）ありの過去タスクは片付け済み（finished）
  const cMain = store.chats.create({ project_id: projectId, provider: "claude", title: "片付け", status: "completed" });
  store.chats.update(cMain.id, { finished_worktree_branch: "task/old" });
  await api("POST /api/projects/:projectId/tasks/:number/chats", { params: { projectId, number: n4 }, body: { chat_id: cMain.id } });
  const d4b = (await api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number: n4 } })).body;
  assert.deepEqual(d4b.impl_workplace, { kind: "unavailable", reason: "finished", worktree_path: null, recorded: false });

  // finished_worktree_branch がクリアされた後でも、直近の workplace_moved が worktree_finished なら片付け済みになる
  store.chats.update(cMain.id, { finished_worktree_branch: null });
  store.events.add(cMain.id, {
    type: "workplace_moved",
    from: { project_id: projectId, dir: "/repo-wt", branch: "task/old", worktree_path: "/repo-wt" },
    to: { project_id: projectId, dir: project.repo_path, branch: "main", worktree_path: null },
    reason: "worktree_finished",
  });
  const d4c = (await api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number: n4 } })).body;
  assert.deepEqual(d4c.impl_workplace, { kind: "unavailable", reason: "finished", worktree_path: null, recorded: false });
});

test("new-chat & fix-chat: provider と options（model・effort・fast_mode・ultracode と規模）を反映し、permission_mode は既定/現在値を保つ", async () => {
  const { api, call, provider, store, projectId, create, confirm, newChat } = setupStart();
  provider.models = async () => [
    { value: "gpt-light", label: "GPT Light", description: "", efforts: ["low", "high"], supports_auto_mode: true, supports_fast_mode: true, is_default: true },
    { value: "opus", label: "Opus", description: "", efforts: ["low", "high"], supports_auto_mode: true, supports_fast_mode: true },
  ];
  // プロジェクトの Claude 既定権限モードを acceptEdits に設定しておき、new-chat で permission_mode を混ぜても無視されるか確認する
  await api("PUT /api/projects/:projectId/ai-defaults", {
    params: { projectId },
    body: { provider: "codex" satisfies ProviderId, options: { permission_mode: "acceptEdits" } },
  });

  const n = await create("AI設定受け渡し");
  await confirm(n);

  // 1. new-chat で provider と options を指定（permission_mode を不正に含めても上書きしない）
  const created = await newChat(n, {
    text: "Codex で実装",
    kind: "execute",
    provider: "codex",
    options: { model: "gpt-light", effort: "high", fast_mode: true, permission_mode: "plan" },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.chat.provider, "codex");
  assert.equal(created.body.chat.model, "gpt-light");
  assert.equal(created.body.chat.effort, "high");
  assert.equal(created.body.chat.fast_mode, true);
  assert.equal(created.body.chat.permission_mode, "acceptEdits");
  await untilIdle({ call }, created.body.chat.id);

  // 2. 作業中チャットへ fix-chat で options を渡し、送信待ち消化時に反映される（権限モードは acceptEdits のまま）
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_review_waiting", via: "menu" } });
  // 人が足した指摘には ☑ が付くので、そのまま直すボタンで直せる
  await api("POST /api/projects/:projectId/tasks/:number/findings", {
    params: { projectId, number: n },
    body: { title: "指摘1", body: "修正してください" },
  });
  await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: n }, body: { state: "impl_review_checking", via: "menu" } });

  const release = provider.hold();
  try {
    const busyChat = await api("POST /api/chats/:chatId/messages", {
      params: { chatId: created.body.chat.id },
      body: { text: "先発作業" },
    });
    assert.equal(busyChat.status, 200);

    const queuedFix = await call("POST", `/api/projects/${projectId}/tasks/${n}/fix-chat`, {
      chat_id: created.body.chat.id,
      text: "指摘を直す",
      kind: "review_fix",
      options: { model: "opus", effort: "low", fast_mode: false, ultracode: true, workflow_size: "small", permission_mode: "plan" },
    });
    assert.equal(queuedFix.status, 200);
    const fixBody = queuedFix.body as { result: string };
    assert.equal(fixBody.result, "queued");
    // 待機中は先発作業のモデル設定のまま、送信待ちに options が保持されている
    const duringWait = store.chats.get(created.body.chat.id)!;
    assert.equal(duringWait.model, "gpt-light");

    // 先発完了 → 後続の修正開始時に options が反映され、permission_mode は変わらない
    release();
    await untilIdle({ call }, created.body.chat.id);
    const afterFix = store.chats.get(created.body.chat.id)!;
    assert.equal(afterFix.model, "opus");
    assert.equal(afterFix.effort, "low");
    assert.equal(afterFix.fast_mode, false);
    assert.deepEqual([afterFix.ultracode, afterFix.workflow_size], [true, "small"]);
    assert.equal(afterFix.permission_mode, "acceptEdits");
  } finally {
    release();
  }
});
