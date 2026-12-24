// API のテスト: 頼むボタンごとの移し方（@shared/tasks/startButtons の表をコアも読む）。仕様側の［仕様レビュー開始］・［仕様修正開始］・
// 仕様レビュー修正済みの［再レビュー］と［実行する］（本文の kind で分かれる）・仕様レビューの回は送られたとき（onStart）に始まること
// （送信待ちのあいだは始めず、中断した回は送るときに比べる）・実装の作業場所を記録するボタン。共通の準備は testing/testServer.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { FixTaskChatBody, NewTaskChatBody, StartTaskChatBody, TaskDetail, TaskPatch } from "@shared/tasks/types";
import type { FeatureName } from "@/foundation/core/feature";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { liveOf, untilIdle } from "@/features/chat/core/testing";
import { errorOf, setup, until, watchTools } from "@/app/core/testing/testServer";

function setupButtons(features: readonly FeatureName[] = ["tasks"]) {
  const t = setup({ features });
  const projectId = t.project.id;
  const params = { projectId, number: 1 };
  const create = () => t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name: "ボタン" } });
  const detail = async () => (await t.api("GET /api/projects/:projectId/tasks/:number", { params })).body as TaskDetail;
  const patch = (body: TaskPatch) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params, body });
  const newChat = (body: NewTaskChatBody) => t.api("POST /api/projects/:projectId/tasks/:number/new-chat", { params, body });
  const fixChat = (body: FixTaskChatBody) => t.api("POST /api/projects/:projectId/tasks/:number/fix-chat", { params, body });
  const startChat = (body: StartTaskChatBody) => t.api("POST /api/projects/:projectId/tasks/:number/start-chat", { params, body });
  const addFinding = async (title: string) => (await t.api("POST /api/projects/:projectId/tasks/:number/findings", { params, body: { title } })).body.findings.find((f) => f.title === title)!;
  const selectFix = (findingId: number, selected: boolean) =>
    t.api("PATCH /api/projects/:projectId/tasks/:number/findings/:findingId", { params: { ...params, findingId }, body: { selected_for_fix: selected } });
  return { ...t, projectId, params, create, detail, patch, newChat, fixChat, startChat, addFinding, selectFix };
}

test("仕様側: ［仕様レビュー開始］で仕様レビュー中へ（回も始まる）。［仕様修正開始］は ☑ がなければ断り、あれば仕様レビュー修正中へ。どれも実装の作業場所は書かない", async () => {
  const { call, create, patch, newChat, fixChat, addFinding, selectFix } = setupButtons();
  await create();
  const reviewing = await newChat({ text: "仕様を見て", kind: "spec_review" });
  assert.equal(reviewing.status, 201);
  const started = reviewing.body.detail;
  assert.deepEqual([started.task.state, started.task.review_started, started.reviews.map((r) => [r.side, r.review_number, r.status])], ["spec_reviewing", true, [["spec", 1, "in_progress"]]]);
  assert.equal(started.impl_workplace.recorded, false);
  const chatId = reviewing.body.chat.id;
  await untilIdle({ call }, chatId);

  // 人が足した指摘（仕様の側。☑ が付く）。確認にしてから ☑ を外すと、［仕様修正開始］は移さずに断る
  const finding = await addFinding("用語の揺れ");
  assert.deepEqual([finding.side, finding.selected_for_fix], ["spec", true]);
  await patch({ state: "spec_review_checking", via: "menu" });
  await selectFix(finding.id, false);
  const refused = await fixChat({ chat_id: chatId, text: "直して", kind: "spec_fix" });
  assert.equal(refused.status, 409);
  assert.match(errorOf(refused), /直す指摘に ☑ を付けてください/);
  // 仕様レビュー確認の直すボタンは［仕様修正開始］だけ
  assert.match(errorOf(await newChat({ text: "直して", kind: "review_fix" })), /仕様レビュー確認のタスクには「実装後レビュー指摘を直す」で頼めません/);

  await selectFix(finding.id, true);
  const fixing = await fixChat({ chat_id: chatId, text: "直して", kind: "spec_fix" });
  assert.equal(fixing.status, 200);
  assert.deepEqual([fixing.body.detail.task.state, fixing.body.detail.impl_workplace.recorded], ["spec_review_fixing", false]);
  await untilIdle({ call }, chatId);
  // 仕様レビュー修正中の［続ける］（spec_fix の文）は移さない
  const cont = await newChat({ text: "続けて", kind: "spec_fix" });
  assert.deepEqual([cont.status, cont.body.detail.task.state], [201, "spec_review_fixing"]);
  await untilIdle({ call }, cont.body.chat.id);
});

test("仕様レビュー修正済みの 2 つのボタンは本文の kind で行き先が分かれる（［再レビュー］は仕様レビュー中・［実行する］は実装ステップ作成で実装の作業場所を記録）", async () => {
  const { call, create, patch, newChat } = setupButtons();
  await create();
  await patch({ state: "spec_review_fixed", via: "menu" });
  const again = await newChat({ text: "もう一度見て", kind: "spec_review" });
  assert.deepEqual([again.status, again.body.detail.task.state, again.body.detail.task.review_started], [201, "spec_reviewing", true]);
  await untilIdle({ call }, again.body.chat.id);
  await patch({ state: "spec_review_checking", via: "menu" });
  await patch({ state: "spec_review_fixed", via: "menu" });

  const run = await newChat({ text: "実行して", kind: "execute" });
  assert.equal(run.status, 201);
  assert.deepEqual([run.body.detail.task.state, run.body.detail.impl_workplace], ["impl_step_writing", { kind: "main", recorded: true }]);
  await untilIdle({ call }, run.body.chat.id);
  // 実装ステップ作成には頼むボタンがない（AI がステップを書いて実装中へ移す）
  assert.match(errorOf(await newChat({ text: "続けて", kind: "continue" })), /実装ステップ作成のタスクには「続ける」で頼めません/);
});

test("送信待ち（信頼待ち）に入った［仕様レビュー開始］も押したときに仕様レビュー中へ移し、回は信頼して送られたとき（onStart）に始まる", async () => {
  const t = setupButtons(["tasks", "queue", "projectTrust"]);
  const { api, call, provider, project, projectId, create, detail, newChat } = t;
  fs.writeFileSync(path.join(project.repo_path, ".mcp.json"), JSON.stringify({ mcpServers: { db: { command: "node", args: ["db.mjs"] } } }));
  await create();
  const tools = watchTools(t, t.mcpTools);
  const queued = await newChat({ text: "仕様を見て", kind: "spec_review" });
  assert.equal(queued.status, 201);
  assert.deepEqual([queued.body.detail.task.state, queued.body.detail.task.review_started], ["spec_reviewing", false]);
  assert.equal((await liveOf(t, queued.body.chat.id)).queue.waiting, "trust");

  // 信頼すると送られ、AI が実際に始めたとき（onStart）に回が始まる（AI がまだ何も書いていなくても）。そのあとの観点はその回に書く
  await api("PUT /api/projects/:projectId/trust", { params: { projectId }, body: { trust: "trusted", mcps: [{ file: ".mcp.json", name: "db" }] } });
  await until(() => provider.prompts.at(-1) === "仕様を見て");
  await untilIdle({ call }, queued.body.chat.id);
  const sent = await detail();
  assert.deepEqual([sent.task.state, sent.task.review_started, sent.reviews.map((r) => [r.side, r.review_number, r.status])], ["spec_reviewing", true, [["spec", 1, "in_progress"]]]);
  await tools.call("edit_task", { kind: "write_viewpoints", number: 1, viewpoints: [{ text: "用語" }] });
  assert.deepEqual((await detail()).reviews.map((r) => [r.side, r.review_number, r.status]), [["spec", 1, "in_progress"]]);
});

test("いまあるチャットで頼んだ［仕様レビュー開始］は、送信待ちのあいだは回を始めず、送られたときに始める（中断した回はそのときに比べる）。仕様レビュー中の［続ける］は進行中の回の続き", async () => {
  const t = setupButtons(["tasks", "queue"]);
  const { api, call, provider, store, project, projectId, create, detail, patch, newChat, startChat } = t;
  await create();
  const taskMd = path.join(t.noteFake.defaultDir, project.name, "_tasks", "0001_ボタン", "ボタン.md");
  const rounds = async () => (await detail()).reviews.map((r) => `${r.side} ${r.review_number} ${r.status}`);
  // 1 回目の仕様レビュー（すぐ送ったので、そのとき回が始まる）を、中断して仕様作成へ戻す
  const first = await newChat({ text: "仕様を見て", kind: "spec_review" });
  await untilIdle({ call }, first.body.chat.id);
  assert.equal((await patch({ state: "spec_writing", via: "undo" })).status, 200);
  assert.deepEqual(await rounds(), ["spec 1 interrupted"]);

  // 作業中のチャットに頼むと送信待ちに入る。状態は押したときに移すが、回はまだ始めない
  const target = store.chats.create({ project_id: projectId, provider: "claude", title: "頼む先", status: "completed" });
  const release = provider.hold();
  assert.equal((await api("POST /api/chats/:chatId/messages", { params: { chatId: target.id }, body: { text: "先の作業" } })).status, 200);
  await until(() => provider.prompts.at(-1) === "先の作業");
  const asked = await startChat({ chat_id: target.id, text: "もう一度見て", kind: "spec_review" });
  assert.deepEqual([asked.body.result, asked.body.detail.task.state, asked.body.detail.task.review_started], ["queued", "spec_reviewing", false]);
  assert.deepEqual(await rounds(), ["spec 1 interrupted"]);
  // 送信待ちのあいだに直した .md も、送られたときに比べる（変わっていれば、中断した回を閉じて新しい回）
  fs.appendFileSync(taskMd, "\n直した\n");
  release();
  await until(() => provider.prompts.at(-1) === "もう一度見て");
  await untilIdle({ call }, target.id);
  assert.deepEqual([(await detail()).task.review_started, await rounds()], [true, ["spec 1 closed", "spec 2 in_progress"]]);

  // 仕様レビュー中の［続ける］は、送られたときも進行中の回を比べずに続ける（新しい回にしない）
  fs.appendFileSync(taskMd, "\nさらに直した\n");
  const cont = await startChat({ chat_id: target.id, text: "続けて", kind: "spec_review" });
  assert.deepEqual([cont.status, cont.body.result], [200, "sent"]);
  await until(() => provider.prompts.at(-1) === "続けて");
  await untilIdle({ call }, target.id);
  assert.deepEqual(await rounds(), ["spec 1 closed", "spec 2 in_progress"]);
});

test("実装後レビュー修正中の［続ける］は移さず、頼んだチャットの作業場所を実装の作業場所に記録する", async () => {
  const { call, project, create, patch, newChat, addFinding } = setupButtons(["tasks", "worktrees"]);
  gitRepo({ dir: project.repo_path, files: { "a.txt": "a\n" } });
  await create();
  // 修正の状態へ入るには直す指摘が要る（範囲は両方の側。人が足した指摘には ☑ が付く）
  await addFinding("直す");
  assert.equal((await patch({ state: "impl_review_fixing", via: "start", impl_workplace: { kind: "main", worktree_path: null } })).status, 200);
  const cont = await newChat({ text: "続けて", kind: "continue", new_worktree_branch: "task/0001-fix" });
  assert.equal(cont.status, 201);
  const wt = cont.body.chat.worktree_path;
  assert.ok(wt);
  assert.equal(cont.body.detail.task.state, "impl_review_fixing");
  assert.deepEqual(cont.body.detail.impl_workplace, { kind: "worktree", worktree_path: wt, branch: "task/0001-fix", recorded: true });
  await untilIdle({ call }, cont.body.chat.id);
});

test("いまあるチャットに頼む（start-chat）: ボタンの移す先へ移し、頼んだチャットを作業を頼まれたチャットにして作業場所を記録してから送る。ボタンのない状態は断り、直すボタンと実装後レビューは fix-chat・review-chat で頼む", async () => {
  const { api, call, provider, store, projectId, params, create, patch, startChat } = setupButtons();
  await create();
  assert.equal((await api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "作る" } })).status, 201);
  await patch({ state: "impl_waiting", via: "menu" });
  const target = store.chats.create({ project_id: projectId, provider: "claude", title: "頼む先", status: "completed" });
  const run = await startChat({ chat_id: target.id, text: "実行して", kind: "execute" });
  assert.equal(run.status, 200);
  assert.deepEqual(
    [run.body.result, run.body.detail.task.state, run.body.detail.task.worker_chat_id, run.body.detail.impl_workplace],
    ["sent", "impl_step_writing", target.id, { kind: "main", recorded: true }],
  );
  await until(() => provider.prompts.at(-1) === "実行して");
  await untilIdle({ call }, target.id);
  assert.match(errorOf(await startChat({ chat_id: target.id, text: "続けて", kind: "continue" })), /実装ステップ作成のタスクには「続ける」で頼めません/);
  const wrong = await startChat({ chat_id: target.id, text: "見て", kind: "review" });
  assert.deepEqual([wrong.status, errorOf(wrong)], [400, "直すボタンは fix-chat、実装後レビューは review-chat で頼みます"]);
});
