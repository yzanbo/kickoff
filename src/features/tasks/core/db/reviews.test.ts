import assert from "node:assert/strict";
import { test } from "vitest";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { testStore } from "@/app/core/testing/testStore";
import { createReviewStore } from "./reviews";
import { deriveLegacyReviews } from "./reviewLegacy";
import { createTaskStore } from "./tasks";

function setupDb() {
  const store = testStore();
  const clock = manualClock(Date.parse("2026-12-01T00:00:00.000Z"));
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const tasks = createTaskStore(store.db, clock);
  const reviews = createReviewStore(store.db, clock);
  const task = tasks.insert({ project_id: project.id, number: 1, folder: "0001_テスト", state: "impl_reviewing" });
  return { store, clock, projectId: project.id, tasks, reviews, task };
}

test("レビューの回・指摘・再指摘・修正対象: 完了時の件数を固定し、再指摘の経緯と各回の報告を保持する", () => {
  const { store, clock, reviews, task } = setupDb();
  try {
    // 1 回目レビュー開始（ワークツリーを記録）・再開しても回は増えない
    const r1 = reviews.startOrResumeReview(task.id, 1, { kind: "worktree", worktree_path: "/tmp/wt-1" });
    const r1Resumed = reviews.startOrResumeReview(task.id, 1);
    assert.equal(r1Resumed.id, r1.id);
    assert.equal(reviews.completedCountOf(task.id), 0);

    // 1 回目で指摘を 2 件登録し、完了する
    const f1 = reviews.addFinding(task.id, { reviewId: r1.id, title: "境界値チェック不足", body: "0 件のとき落ちる", evidence: "src/a.ts:12", actor: "ai" });
    const f2 = reviews.addFinding(task.id, { reviewId: r1.id, title: "エラー文言が曖昧", body: "理由を含める", evidence: null, actor: "ai" });
    clock.advance(60_000);
    const done1 = reviews.completeActiveReview(task.id, 1, clock.iso());
    assert.equal(done1.finding_count, 2);
    assert.equal(done1.status, "completed");
    assert.equal(done1.workplace_kind, "worktree");
    assert.equal(done1.worktree_path, "/tmp/wt-1");
    assert.equal(reviews.completedCountOf(task.id), 1);

    // 指摘 1 を修正対象に選び、修正済み・指摘 2 を見送りにする（もう付いている印は数えず、ほかの指摘の印は外さない）
    assert.deepEqual(reviews.markFixTargets(task.id, [f1.id]), [f1.id]);
    assert.deepEqual(reviews.markFixTargets(task.id, [f1.id, f2.id]), [f2.id]);
    reviews.unmarkFixTargets(task.id, [f2.id]);
    assert.deepEqual(reviews.findingSummaryOf(task.id), { open: 2, total: 2, selectedTotal: 1, selectedDone: 0 });
    clock.advance(60_000);
    reviews.updateFindingStatus(task.id, f1.id, { status: "fixed", note: "0 件ガードを追加", reviewId: null, actor: "ai" });
    assert.deepEqual(reviews.findingSummaryOf(task.id), { open: 1, total: 2, selectedTotal: 1, selectedDone: 1 });
    reviews.updateFindingStatus(task.id, f2.id, { status: "wont_fix", note: "別タスクで対応", reviewId: null, actor: "user" });
    assert.deepEqual(reviews.findingSummaryOf(task.id), { open: 0, total: 2, selectedTotal: 1, selectedDone: 1 });

    // 2 回目（再レビュー）で同じ問題 f1 を再指摘し、完了する
    const r2 = reviews.startOrResumeReview(task.id, 1, { kind: "worktree", worktree_path: "/tmp/wt-1" });
    assert.equal(r2.review_number, 2);
    clock.advance(60_000);
    const reopened = reviews.updateFindingStatus(task.id, f1.id, { status: "open", note: "負数のケースが残っている", reviewId: r2.id, actor: "ai" });
    assert.equal(reopened.status, "open");
    assert.equal(reopened.resolution, null);
    assert.deepEqual(
      reopened.entries.map((e) => [e.kind, e.review_number, e.note]),
      [
        ["reported", 1, null],
        ["fixed", null, "0 件ガードを追加"],
        ["reopened", 2, "負数のケースが残っている"],
      ],
    );
    clock.advance(60_000);
    const done2 = reviews.completeActiveReview(task.id, 1, clock.iso());
    assert.equal(done2.finding_count, 1);

    // 1 回目の完了件数は当時の 2 件のまま固定
    const list = reviews.listReviews(task.id);
    assert.deepEqual(list.map((r) => [r.review_number, r.finding_count]), [[1, 2], [2, 1]]);

    // 3 回目は指摘 0 件で完了 → 累計が 3 回になり finding_count = 0
    reviews.startOrResumeReview(task.id, 1, { kind: "main", worktree_path: null });
    clock.advance(60_000);
    const done3 = reviews.completeActiveReview(task.id, 1, clock.iso());
    assert.equal(done3.finding_count, 0);
    assert.equal(reviews.completedCountOf(task.id), 3);

    // 4 回目を始めて、また始めても同じ回の続き（完了回数は 3 のまま）
    const r4 = reviews.startOrResumeReview(task.id, 1, { kind: "main", worktree_path: null });
    assert.equal(reviews.startOrResumeReview(task.id, 1).id, r4.id);
    assert.equal(reviews.completedCountOf(task.id), 3);
    assert.equal(reviews.activeReview(task.id)?.review_number, 4);
  } finally {
    store.close();
  }
});

test("deriveLegacyReviews: 旧控えの history（いまの状態へ割り当て済み）から実装後レビュー中 → 実装後レビュー確認の完了回数と進行中の回だけを導く", () => {
  const derived = deriveLegacyReviews(
    [
      { from: "impl_review_waiting", to: "impl_reviewing", reason: null, actor: "user", at: "2026-12-01T00:00:00Z" },
      { from: "impl_reviewing", to: "impl_review_checking", reason: null, actor: "ai", at: "2026-12-01T01:00:00Z" },
      { from: "impl_review_checking", to: "spec_writing", reason: null, actor: "user", at: "2026-12-02T00:00:00Z" },
      { from: "impl_review_waiting", to: "impl_reviewing", reason: null, actor: "user", at: "2026-12-03T00:00:00Z" },
    ],
    2,
    "impl_reviewing",
    "2026-12-03T00:00:00Z",
  );
  assert.deepEqual(
    derived.map((r) => [r.review_number, r.impl_round, r.status, r.finding_count, r.completed_at]),
    [
      [1, 1, "completed", null, "2026-12-01T01:00:00Z"],
      [2, 2, "in_progress", null, null],
    ],
  );
});
