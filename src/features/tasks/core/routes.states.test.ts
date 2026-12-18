// API のテスト: 状態を移す（移しても修正対象の印・ステップの確定・レビューの記録を消さないこと）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import type { TaskDetail } from "@shared/tasks/types";
import { setup } from "@/app/core/testing/testServer";

function setupMoves() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const create = async (name: string) => (await t.api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).body.task.number as number;
  const detail = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body as TaskDetail;
  const patch = (number: number, body: Parameters<typeof t.api<"PATCH /api/projects/:projectId/tasks/:number">>[1]["body"]) =>
    t.api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number }, body });
  const move = (number: number, state: TaskState) => patch(number, { state });
  return { ...t, projectId, create, detail, patch, move };
}

test("移しても消さない: 進行中のレビューの記録は抜けても残って戻れば同じ回の続きになり、修正対象の印とステップの確定はどこへ移しても残る", async () => {
  const { api, projectId, create, detail, patch, move } = setupMoves();
  const n = await create("消さない");
  const params = { projectId, number: n };
  await api("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text: "作る" } });
  const confirmedAt = (await api("POST /api/projects/:projectId/tasks/:number/confirm", { params })).body.task.steps_confirmed_at;
  assert.notEqual(confirmedAt, null);
  await move(n, "implementing");
  await move(n, "impl_review_waiting");
  await move(n, "impl_reviewing");
  const finding = (await api("POST /api/projects/:projectId/tasks/:number/findings", { params, body: { title: "境界値" } })).body.findings[0]!;
  const review = (await detail(n)).reviews[0]!;

  // レビュー中から確認以外へ抜けても、進行中のレビューと、そこで足した指摘は残る
  await move(n, "spec_writing");
  const left = await detail(n);
  assert.deepEqual(
    left.reviews.map((r) => [r.id, r.status]),
    [[review.id, "in_progress"]],
  );
  assert.deepEqual(
    left.findings.map((f) => f.id),
    [finding.id],
  );
  assert.equal(left.task.steps_confirmed_at, confirmedAt);
  // 戻ると新しい回を作らず、同じ回の続きになる。確認へ移すと、その回で足した指摘を数えて終える
  await move(n, "impl_reviewing");
  await move(n, "impl_review_checking");
  assert.deepEqual(
    (await detail(n)).reviews.map((r) => [r.id, r.review_number, r.status, r.finding_count]),
    [[review.id, 1, "completed", 1]],
  );

  // 修正対象の印は、レビュー中から確認へ移しても、仕様作成・完了・取消へ移しても外れない
  assert.equal((await patch(n, { state: "impl_review_fixing", fix_finding_ids: [finding.id] })).status, 200);
  for (const state of ["impl_reviewing", "impl_review_checking", "spec_writing", "done", "cancelled"] as const) {
    await move(n, state);
    assert.deepEqual(
      (await detail(n)).findings.map((f) => f.selected_for_fix),
      [true],
      state,
    );
  }
  assert.equal((await detail(n)).task.steps_confirmed_at, confirmedAt);
});
