import assert from "node:assert/strict";
import { test } from "vitest";
import { makeWorktree } from "@shared/foundation/testing/data";
import { makeTaskDetail, makeTaskReview, makeTaskReviewFinding, makeTaskSummary } from "@shared/tasks/testing";
import { fixWorkplaceStateOf, reviewFindingCountLabel, reviewSectionSummaryOf, reviewsViewOf } from "./taskReviewsModel";

test("reviewSectionSummaryOf: レビュー完了回数と未対応/全件数を計算し、旧資料のみなら記録なしを表示する", () => {
  assert.deepEqual(reviewSectionSummaryOf(makeTaskSummary(1, { review_completed_count: 2, open_findings_count: 1, total_findings_count: 3 }), 0), {
    completedLabel: "レビュー完了 2 回",
    findingLabel: "未対応 1 / 全 3 件",
  });
  assert.deepEqual(reviewSectionSummaryOf(makeTaskSummary(1, { review_completed_count: 0, open_findings_count: 0, total_findings_count: 0 }), 2), {
    completedLabel: "レビュー完了回数の記録なし",
    findingLabel: "指摘 0 件",
  });
  assert.deepEqual(reviewSectionSummaryOf(makeTaskSummary(1, { review_completed_count: 0, open_findings_count: 0, total_findings_count: 0 }), 0), {
    completedLabel: "レビュー完了 0 回",
    findingLabel: "指摘 0 件",
  });
  assert.equal(reviewFindingCountLabel(null), "指摘数: 記録なし");
  assert.equal(reviewFindingCountLabel(0), "指摘なし");
  assert.equal(reviewFindingCountLabel(3), "指摘 3 件");
});

test("reviewsViewOf: 完了済みの回を新しい順に並べ、進行中がないときは最新回だけ既定で開く", () => {
  const r1 = makeTaskReview(1, { review_number: 1, finding_count: 1 });
  const r2 = makeTaskReview(2, { review_number: 2, finding_count: 0 });
  const r3 = makeTaskReview(3, { review_number: 3, status: "in_progress", finding_count: null, completed_at: null });
  const f1 = makeTaskReviewFinding(10, "問題 1");
  const manual = makeTaskReviewFinding(20, "手動", {
    first_review_id: null,
    first_review_number: null,
    entries: [{ id: 200, review_id: null, review_number: null, kind: "reported", note: null, actor: "user", created_at: "2026-12-01T00:00:00Z" }],
  });

  const withoutActive = reviewsViewOf(makeTaskDetail(1, { reviews: [r1, r2], findings: [f1, manual] }), ["レビュー 2.md", "レビュー.md"]);
  assert.equal(withoutActive.active, null);
  assert.deepEqual(
    withoutActive.completed.map((c) => [c.review.review_number, c.countLabel, c.defaultOpen]),
    [
      [2, "指摘なし", true],
      [1, "指摘 1 件", false],
    ],
  );
  assert.deepEqual(withoutActive.standalone.map((f) => f.id), [20]);
  assert.deepEqual(withoutActive.legacyFiles, ["レビュー 2.md", "レビュー.md"]);

  const withActive = reviewsViewOf(makeTaskDetail(1, { reviews: [r1, r2, r3], findings: [f1] }), []);
  assert.equal(withActive.active?.label, "3 回目のレビュー中");
  assert.deepEqual(
    withActive.completed.map((c) => c.defaultOpen),
    [false, false],
  );
});

test("fixWorkplaceStateOf: レビュー時の作業場所が使えるなら既定にし、使えない・不明なときは利用者に選択を促す", () => {
  const wt = makeWorktree("/wt/a", { branch: "task/0001-a" });
  const ok = fixWorkplaceStateOf([makeTaskReview(1, { workplace_kind: "worktree", worktree_path: "/wt/a" })], [wt]);
  assert.equal(ok.defaultPath, "/wt/a");
  assert.equal(ok.notice, null);

  const missing = fixWorkplaceStateOf([makeTaskReview(1, { workplace_kind: "worktree", worktree_path: "/wt/gone" })], [wt]);
  assert.equal(missing.defaultPath, null);
  assert.match(missing.notice ?? "", /使えないため/);

  const unknown = fixWorkplaceStateOf([makeTaskReview(1, { workplace_kind: null })], [wt]);
  assert.equal(unknown.defaultPath, null);
  assert.match(unknown.notice ?? "", /記録されていないため/);
});
