// API のテスト: 状態を移す（移し方 via で人がメニュー・ドラッグから AI の番（青）へ入れないこと・移しても修正対象の印・ステップのリストの確定・レビューの記録を消さないこと）
import assert from "node:assert/strict";
import { test } from "vitest";
import { isAiTurnState, TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { AI_TURN_ENTRY_NOTE } from "@shared/tasks/flow";
import type { TaskDetail, TaskMoveVia } from "@shared/tasks/types";
import { errorOf, setup } from "@/app/core/testing/testServer";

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

test("移し方: メニュー・ドラッグでは AI の番（青）へ入れず（理由を添えて 400・何も変えない）、知らせ・元に戻す・頼むボタンでは入れる。移し方を省くと 400", async () => {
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

  // 人の番・完了・取消へは、メニュー・ドラッグで移せる
  assert.equal((await move(n, "impl_review_checking", "drag")).body.task.state, "impl_review_checking");
  assert.equal((await move(n, "done", "menu")).body.task.state, "done");
  // 知らせ・元に戻す・頼むボタンは青へも入れる
  for (const [state, via] of [
    ["implementing", "notice"],
    ["impl_review_fixing", "undo"],
    ["impl_reviewing", "start"],
  ] as const) {
    assert.equal((await move(n, state, via)).body.task.state, state);
  }
  // もうその状態にいても、メニューからは断る（移し方を取り違えた呼び出しを、何もせずに通さない）
  assert.equal((await move(n, "impl_reviewing", "menu")).status, 400);

  // 移し方を省くと青でなくても断り、入れない移し方と同じく、一緒に書いた名前も変えない（半分だけ変えない）
  const missing = await patch(n, { state: "done", name: "変えない" });
  assert.equal(missing.status, 400);
  assert.match(errorOf(missing), /移し方（via）/);
  assert.equal((await patch(n, { state: "implementing", via: "drag", name: "変えない" })).status, 400);
  const after = (await detail(n)).task;
  assert.deepEqual([after.state, after.name], ["impl_reviewing", "移し方"]);
  // 状態を移さなければ、移し方は要らない
  assert.equal((await patch(n, { name: "名前だけ" })).status, 200);
  assert.deepEqual(await stateMoves(n), [
    "spec_writing→impl_review_checking",
    "impl_review_checking→done",
    "done→implementing",
    "implementing→impl_review_fixing",
    "impl_review_fixing→impl_reviewing",
  ]);
});

test("移しても消さない: 進行中のレビューの記録は抜けても残って戻れば同じ回の続きになり、修正対象の印とステップのリストの確定はどこへ移しても残る", async () => {
  const { api, projectId, create, detail, patch, move } = setupMoves();
  const n = await create("消さない");
  const params = { projectId, number: n };
  await api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "作る" } });
  await move(n, "impl_waiting", "menu");
  // 実装中に入ったときに「実装 1」を確定する
  const confirmedAt = ((await move(n, "implementing", "start")).body as TaskDetail).step_lists.at(0)?.confirmed_at ?? null;
  assert.notEqual(confirmedAt, null);
  await move(n, "impl_review_waiting", "menu");
  await move(n, "impl_reviewing", "start");
  const finding = (await api("POST /api/projects/:projectId/tasks/:number/findings", { params, body: { title: "境界値" } })).body.findings[0]!;
  const review = (await detail(n)).reviews[0]!;

  // レビュー中から確認以外へ抜けても、進行中のレビューと、そこで足した指摘は残る
  await move(n, "spec_writing", "menu");
  const left = await detail(n);
  assert.deepEqual(
    left.reviews.map((r) => [r.id, r.status]),
    [[review.id, "in_progress"]],
  );
  assert.deepEqual(
    left.findings.map((f) => f.id),
    [finding.id],
  );
  assert.deepEqual(
    left.step_lists.map((l) => l.confirmed_at),
    [confirmedAt],
  );
  // 戻ると新しい回を作らず、同じ回の続きになる。確認へ移すと、その回で足した指摘を数えて終える
  await move(n, "impl_reviewing", "start");
  await move(n, "impl_review_checking", "menu");
  assert.deepEqual(
    (await detail(n)).reviews.map((r) => [r.id, r.review_number, r.status, r.finding_count]),
    [[review.id, 1, "completed", 1]],
  );

  // 修正対象の印は、レビュー中から確認へ移しても、仕様作成・完了・取消へ移しても外れない
  assert.equal((await patch(n, { state: "impl_review_fixing", via: "start", fix_finding_ids: [finding.id] })).status, 200);
  for (const [state, via] of [
    ["impl_reviewing", "start"],
    ["impl_review_checking", "menu"],
    ["spec_writing", "drag"],
    ["done", "menu"],
    ["cancelled", "menu"],
  ] as const) {
    await move(n, state, via);
    assert.deepEqual(
      (await detail(n)).findings.map((f) => f.selected_for_fix),
      [true],
      state,
    );
  }
  // 実装後レビュー修正中に入ったときに作って確定した「直し 1」も、「実装 1」の確定の時刻も残る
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
