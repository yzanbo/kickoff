// API のテスト: 設計の 2 つの状態の流れ（［設計を頼む］→ 設計中 → 設計確認 → ［実行する］）と、設計に戻っても前のステップとレビューが残ること・
// 設計確認から始めた再レビューの中断と［完了にしない］で設計確認へ戻ること。担当の替わり方は tools.locks.test.ts と routes.stoppedWork.test.ts
import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import { AI_TURN_ENTRY_NOTE } from "@shared/tasks/flow";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import type { TaskDetail, TaskPatch } from "@shared/tasks/types";
import { untilIdle } from "@/features/chat/core/testing";
import { errorOf, setup, watchTools } from "@/app/core/testing/testServer";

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
  /** 新しいチャットで頼み、終わったらその作業の AI のツールで状態を移す関数を返す */
  const ask = async (kind: TaskPromptKind) => {
    const res = await t.api("POST /api/projects/:projectId/tasks/:number/new-chat", { params, body: { text: `${kind} を頼む`, kind } });
    assert.equal(res.status, 201, errorOf(res));
    await untilIdle(t, res.body.chat.id);
    const servers = tools.lastTools();
    return { task: res.body.detail.task, chatId: res.body.chat.id, moveByAi: (state: TaskState) => tools.call("edit_task", { kind: "state", number: 1, state }, servers) };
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

test("実装のあとで設計に戻っても、前のステップのチェックとレビューの回・指摘は残る", async () => {
  const { detail, stateOf, move, ask } = await setupDesign();
  const execute = await ask("execute");
  await execute.moveByAi("implementing");
  await execute.moveByAi("impl_review_waiting");
  const review = await ask("review");
  await review.moveByAi("impl_review_checking");
  const before = await detail();

  // チャットで頼まれた AI は、どの状態からでも設計中へ移せる
  await review.moveByAi("design_writing");
  await review.moveByAi("design_checking");
  const after = await detail();
  assert.equal(await stateOf(), "design_checking");
  assert.deepEqual([after.steps, after.step_lists, after.reviews], [before.steps, before.step_lists, before.reviews]);
  await move("impl_waiting");
  assert.equal(await stateOf(), "impl_waiting");
});

test("設計確認から始めた仕様の再レビューを中断すると設計確認へ、完了確認の［完了にしない］でも設計確認へ戻る", async () => {
  const { detail, stateOf, move, ask } = await setupDesign();
  const design = await ask("design");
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
