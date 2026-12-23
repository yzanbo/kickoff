// API のテスト: 設計の 2 つの状態の流れ（［設計を頼む］→ 設計中 → 設計確認 → ［実行する］）と、設計に戻っても前のステップとレビューが残ること・
// 設計確認から始めた再レビューの中断と［完了にしない］で設計確認へ戻ること・［続ける］とロック。AI のツールでの担当の替わり方は tools.locks.test.ts と routes.stoppedWork.test.ts
import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import { AI_TURN_ENTRY_NOTE } from "@shared/tasks/flow";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import type { TaskDetail, TaskPatch } from "@shared/tasks/types";
import { untilIdle } from "@/features/chat/core/testing";
import { errorOf, setup, until, watchTools } from "@/app/core/testing/testServer";

/** ステップを 1 つ書いて実装待ちにしたタスク 1 */
async function setupDesign() {
  const t = setup({ features: ["tasks"] });
  const params = { projectId: t.project.id, number: 1 };
  const tools = watchTools(t, t.mcpTools);
  const detail = async () => (await t.api("GET /api/projects/:projectId/tasks/:number", { params })).body as TaskDetail;
  const stateOf = async () => (await detail()).task.state;
  const patch = (body: TaskPatch) => t.api("PATCH /api/projects/:projectId/tasks/:number", { params, body });
  const move = async (state: TaskState, via: "menu" | "undo" = "menu") => {
    const res = await patch({ state, via });
    assert.equal(res.status, 200, errorOf(res));
  };
  /** 新しいチャットで頼み、終わったらその作業の AI のツール（byAi）と、それで状態を移す関数を返す */
  const ask = async (kind: TaskPromptKind) => {
    const res = await t.api("POST /api/projects/:projectId/tasks/:number/new-chat", { params, body: { text: `${kind} を頼む`, kind } });
    assert.equal(res.status, 201, errorOf(res));
    await untilIdle(t, res.body.chat.id);
    const servers = tools.lastTools();
    const byAi = (name: string, args: Record<string, unknown>) => tools.call(name, { number: 1, ...args }, servers);
    return { task: res.body.detail.task, chatId: res.body.chat.id, byAi, moveByAi: (state: TaskState) => byAi("edit_task", { kind: "state", state }) };
  };
  assert.equal((await t.api("POST /api/projects/:projectId/tasks", { params: { projectId: t.project.id }, body: { name: "設計" } })).status, 201);
  assert.equal((await t.api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "作る" } })).status, 201);
  await move("impl_waiting");
  return { ...t, detail, stateOf, patch, move, ask };
}

test("［設計を頼む］で設計中へ移り、AI が終えると設計確認、［実行する］で実装ステップ作成へ。設計は実装の作業場所を記録せず、AI には設計の決まりが届く", async () => {
  const { provider, detail, stateOf, ask } = await setupDesign();
  const design = await ask("design");
  assert.deepEqual([design.task.state, design.task.worker_chat_id], ["design_writing", design.chatId]);
  assert.match(provider.lastTurnContext ?? "", /- 状態: 設計中[^]*長期運用を考慮して設計します/);
  assert.deepEqual((await detail()).impl_workplace.recorded, false);

  await design.moveByAi("design_checking");
  assert.deepEqual([await stateOf(), (await detail()).task.worker_chat_id], ["design_checking", null]);
  const execute = await ask("execute");
  assert.equal(execute.task.state, "impl_step_writing");
  assert.equal((await detail()).impl_workplace.recorded, true);
});

test("人はメニューとドラッグで設計中へ入れず、設計確認へは入れる。設計確認で頼めるのは［実行する］だけ", async () => {
  const { api, project, stateOf, patch, move } = await setupDesign();
  for (const via of ["menu", "drag"] as const) {
    const res = await patch({ state: "design_writing", via });
    assert.deepEqual([res.status, errorOf(res).includes(AI_TURN_ENTRY_NOTE)], [400, true], via);
  }
  assert.equal(await stateOf(), "impl_waiting");
  await move("design_checking");
  const res = await api("POST /api/projects/:projectId/tasks/:number/new-chat", { params: { projectId: project.id, number: 1 }, body: { text: "x", kind: "design" } });
  assert.match(errorOf(res), /設計確認のタスクには「設計を頼む」で頼めません/);
});

test("実装のあとで設計に戻り、もう一度［実行する］を押しても、前のステップのチェックとレビューの回・指摘は残り、新しいリスト（実装 2）を始める", async () => {
  const { detail, stateOf, ask } = await setupDesign();
  const execute = await ask("execute");
  await execute.moveByAi("implementing");
  await execute.byAi("check_step", { step_id: (await detail()).steps[0]!.id });
  await execute.moveByAi("impl_review_waiting");
  const review = await ask("review");
  await review.byAi("edit_task", { kind: "write_viewpoints", viewpoints: [{ text: "不具合" }] });
  await review.byAi("edit_task", { kind: "add_finding", title: "直す所", body: "内容" });
  await review.moveByAi("impl_review_checking");
  const before = await detail();
  assert.deepEqual([before.steps[0]!.checked_by, before.reviews.length, before.findings.length], ["ai", 1, 1]);

  // チャットで頼まれた AI は、どの状態からでも設計中へ移せる
  await review.moveByAi("design_writing");
  await review.moveByAi("design_checking");
  const after = await detail();
  assert.equal(await stateOf(), "design_checking");
  assert.deepEqual([after.steps, after.step_lists, after.reviews, after.findings], [before.steps, before.step_lists, before.reviews, before.findings]);

  await ask("execute");
  const again = await detail();
  assert.equal(again.task.state, "impl_step_writing");
  assert.deepEqual([again.steps, again.reviews, again.findings], [before.steps, before.reviews, before.findings]);
  assert.deepEqual(
    again.step_lists.map((l) => [l.kind, l.number]),
    [
      ["impl", 1],
      ["impl", 2],
    ],
  );
});

test("設計確認から始めた仕様の再レビューを中断すると設計確認へ、完了確認の［完了にしない］では、移す前の設計中・設計確認へ戻る", async () => {
  const { detail, stateOf, move, ask } = await setupDesign();
  const design = await ask("design");
  await move("done_checking");
  assert.equal((await detail()).task.closing?.back, "design_writing");
  await move("design_writing", "undo");
  assert.equal(await stateOf(), "design_writing");

  await design.moveByAi("design_checking");
  await design.moveByAi("spec_reviewing");
  assert.equal((await detail()).task.review_back_state, "design_checking");
  await move("design_checking", "undo");
  assert.equal(await stateOf(), "design_checking");

  await move("done_checking");
  assert.equal((await detail()).task.closing?.back, "design_checking");
  await move("design_checking", "undo");
  assert.equal(await stateOf(), "design_checking");
});

test("設計中の［続ける］: 頼んだチャットが作業を頼まれたチャットになる（同じチャット・ほかのチャット・新しいチャット）。AI が作業中のあいだは、［続ける］も人の移しも断る", async () => {
  const { api, call, project, provider, detail, ask, patch } = await setupDesign();
  const params = { projectId: project.id, number: 1 };
  const inChat = (chatId: number) => api("POST /api/projects/:projectId/tasks/:number/start-chat", { params, body: { chat_id: chatId, text: "続けて", kind: "design" } });
  const now = async () => [(await detail()).task.state, (await detail()).task.worker_chat_id];
  const first = (await ask("design")).chatId;
  const second = (await ask("design")).chatId;
  assert.notEqual(second, first);
  assert.deepEqual(await now(), ["design_writing", second]);

  for (const chatId of [second, first]) {
    const res = await inChat(chatId);
    assert.equal(res.status, 200, errorOf(res));
    await untilIdle({ call }, chatId);
    assert.deepEqual(await now(), ["design_writing", chatId]);
  }

  const release = provider.hold();
  assert.equal((await inChat(first)).status, 200);
  await until(async () => (await detail()).task.lock !== null);
  const sent = provider.prompts.length;
  assert.deepEqual([(await inChat(first)).status, (await inChat(second)).status, (await patch({ state: "design_checking", via: "menu" })).status], [409, 409, 409]);
  assert.equal(provider.prompts.length, sent);
  release();
  await untilIdle({ call }, first);
  assert.deepEqual(await now(), ["design_writing", first]);
});
