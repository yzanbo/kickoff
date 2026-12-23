// API のテスト: 状態を移す（移し方 via で人がメニュー・ドラッグから AI の番（青）へ入れないこと・移しても直す指摘の ☑・ステップのリストの確定・レビューの記録を消さないこと）。
// レビュー中からの抜け方と回の始め方は routes.reviewRounds.test.ts
import assert from "node:assert/strict";
import { test } from "vitest";
import { isAiTurnState, TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { AI_TURN_ENTRY_NOTE, UNDO_ONLY } from "@shared/tasks/flow";
import type { TaskDetail, TaskMoveVia } from "@shared/tasks/types";
import { sendAndWait } from "@/features/chat/core/testing";
import { errorOf, setup, watchTools } from "@/app/core/testing/testServer";

function setupMoves() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const patch = (number: number, body: Parameters<typeof t.api<"PATCH /api/projects/:projectId/tasks/:number">>[1]["body"]) =>
    t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body });
  const move = (number: number, state: TaskState, via: TaskMoveVia) => patch(number, { state, via });
  const stateMoves = async (number: number) => (await detail(number)).events.flatMap((e) => (e.detail.kind === "state" ? [`${e.detail.from}→${e.detail.to}`] : []));
  return { ...t, projectId, create, detail, patch, move, stateMoves };
}

test("移し方: メニュー・ドラッグでは AI の番（青）へ入れず（理由を添えて 400・何も変えない）、知らせ・元に戻す・頼むボタンでは入れる。元に戻すはレビューの中断と片付けの知らせだけ。移し方を省くと 400", async () => {
  const { create, detail, patch, move, stateMoves } = setupMoves();
  const n = await create("移し方");
  for (const state of TASK_STATES.filter(isAiTurnState)) {
    for (const via of ["menu", "drag"] as const) {
      const refused = await move(n, state, via);
      assert.equal(refused.status, 400, `${state} ${via}`);
      assert.equal(errorOf(refused), AI_TURN_ENTRY_NOTE);
    }
  }
  assert.equal((await detail(n)).task.state, "spec_writing");
  assert.deepEqual(await stateMoves(n), []);

  // 人の番・取消へは、メニュー・ドラッグで移せる
  assert.equal((await move(n, "impl_review_checking", "drag")).body.task.state, "impl_review_checking");
  assert.equal((await move(n, "done_checking", "menu")).body.task.state, "done_checking");
  // 知らせ・頼むボタン・元に戻す（レビューを中断して、入る前の状態へ戻す）は青へも入れる
  for (const [state, via] of [
    ["implementing", "notice"],
    ["impl_reviewing", "start"],
    ["implementing", "undo"],
  ] as const) {
    assert.equal((await move(n, state, via)).body.task.state, state);
  }
  // 元に戻すは、レビュー中からと片付けの知らせのある完了確認・完了・取消からだけ（ほかへの移しに使うと 400・何も変えない）
  const notUndo = await move(n, "impl_review_fixing", "undo");
  assert.deepEqual([notUndo.status, errorOf(notUndo)], [400, UNDO_ONLY]);
  // もうその状態にいても、メニューからは断る（移し方を取り違えた呼び出しを、何もせずに通さない）
  assert.equal((await move(n, "implementing", "menu")).status, 400);

  // 移し方を省くと青でなくても断り、入れない移し方と同じく、一緒に書いた名前も変えない（半分だけ変えない）
  const missing = await patch(n, { state: "done", name: "変えない" });
  assert.equal(missing.status, 400);
  assert.match(errorOf(missing), /移し方（via）/);
  assert.equal((await patch(n, { state: "implementing", via: "drag", name: "変えない" })).status, 400);
  const after = (await detail(n)).task;
  assert.deepEqual([after.state, after.name], ["implementing", "移し方"]);
  // 状態を移さなければ、移し方は要らない
  assert.equal((await patch(n, { name: "名前だけ" })).status, 200);
  assert.deepEqual(await stateMoves(n), [
    "spec_writing→impl_review_checking",
    "impl_review_checking→done_checking",
    "done_checking→implementing",
    "implementing→impl_reviewing",
    "impl_reviewing→implementing",
  ]);
});

test("移しても消さない: 中断して戻しても回（中断中）とそこで足した指摘は残り、直す指摘の ☑ とステップのリストの確定はどこへ移しても残る", async () => {
  const t = setupMoves();
  const { api, projectId, create, detail, patch, move } = t;
  const n = await create("消さない");
  const params = { projectId, number: n };
  await api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "作る" } });
  await move(n, "impl_waiting", "menu");
  // 実装中に入ったときに「実装 1」を確定する
  const confirmedAt = ((await move(n, "implementing", "start")).body as TaskDetail).step_lists.at(0)?.confirmed_at ?? null;
  assert.notEqual(confirmedAt, null);
  await move(n, "impl_review_waiting", "menu");
  await move(n, "impl_reviewing", "start");
  // AI が指摘を書くと回が始まる
  const tools = watchTools(t, t.mcpTools);
  await sendAndWait(t, { projectId, text: "レビューして" });
  await tools.call("edit_task", { kind: "add_finding", number: n, title: "境界値", body: "0 件" });
  const started = await detail(n);
  const [review, finding] = [started.reviews[0], started.findings[0]];
  assert.ok(review && finding);

  // 中断して戻しても、回は中断中で残り、そこで足した指摘とリストの確定も残る
  await move(n, "impl_review_waiting", "undo");
  const left = await detail(n);
  assert.deepEqual(
    left.reviews.map((r) => [r.id, r.status]),
    [[review.id, "interrupted"]],
  );
  assert.deepEqual(
    left.findings.map((f) => [f.id, f.first_review_number]),
    [[finding.id, 1]],
  );
  assert.deepEqual(
    left.step_lists.map((l) => l.confirmed_at),
    [confirmedAt],
  );

  // ☑ は、再レビューから確認へ移しても、仕様作成・完了確認・取消へ移しても外れない
  await move(n, "impl_review_checking", "menu");
  assert.equal((await patch(n, { state: "impl_review_fixing", via: "start" })).status, 200);
  const selected = async () => (await detail(n)).findings.map((f) => f.selected_for_fix);
  await move(n, "impl_reviewing", "start");
  await tools.call("edit_task", { kind: "write_viewpoints", number: n, viewpoints: [{ text: "直したところ" }] });
  assert.deepEqual(await selected(), [true]);
  for (const [state, via] of [
    ["impl_review_checking", "menu"],
    ["spec_writing", "drag"],
    ["done_checking", "menu"],
    ["cancelled", "menu"],
  ] as const) {
    assert.equal((await move(n, state, via)).status, 200, state);
    assert.deepEqual(await selected(), [true], state);
  }
  // 実装後レビュー修正中に入ったときに作って確定した「修正 1」も、「実装 1」の確定の時刻も残る
  const lists = (await detail(n)).step_lists;
  assert.deepEqual(
    lists.map((l) => [l.kind, l.number, l.confirmed_at !== null]),
    [
      ["impl", 1, true],
      ["fix", 1, true],
    ],
  );
  assert.equal(lists.at(0)?.confirmed_at, confirmedAt);
});
