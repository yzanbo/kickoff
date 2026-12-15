import assert from "node:assert/strict";
import { test } from "vitest";
import { completedReviewCountOf, findingCountsOf, findingsInReview, standaloneFindings } from "./reviews";
import { makeTaskReview, makeTaskReviewFinding } from "./testing";

test("findingCountsOf: 未対応・全件・選択した修正対象の進みを数える", () => {
  const findings = [
    makeTaskReviewFinding(1, "未対応・対象", { status: "open", selected_for_fix: true }),
    makeTaskReviewFinding(2, "修正済み・対象", { status: "fixed", selected_for_fix: true }),
    makeTaskReviewFinding(3, "見送り・対象", { status: "wont_fix", selected_for_fix: true }),
    makeTaskReviewFinding(4, "未対応・対象外", { status: "open", selected_for_fix: false }),
  ];
  assert.deepEqual(findingCountsOf(findings), { open: 2, total: 4, selectedTotal: 3, selectedDone: 2 });
});

test("completedReviewCountOf: 完了したレビューの回だけを数え、進行中の回は含めない", () => {
  const reviews = [
    makeTaskReview(1, { status: "completed" }),
    makeTaskReview(2, { status: "completed" }),
    makeTaskReview(3, { status: "in_progress", completed_at: null, finding_count: null }),
  ];
  assert.equal(completedReviewCountOf(reviews), 2);
});

test("findingsInReview / standaloneFindings: 初回報告と再指摘の両方で回に紐づけ、紐づかない手動登録を分ける", () => {
  const f1 = makeTaskReviewFinding(1, "再指摘された問題", {
    entries: [
      { id: 1, review_id: 1, review_number: 1, kind: "reported", note: null, actor: "ai", created_at: "2026-12-01T00:00:00Z" },
      { id: 2, review_id: null, review_number: null, kind: "fixed", note: "直した", actor: "ai", created_at: "2026-12-01T01:00:00Z" },
      { id: 3, review_id: 2, review_number: 2, kind: "reopened", note: "まだ残る", actor: "ai", created_at: "2026-12-01T02:00:00Z" },
    ],
  });
  const f2 = makeTaskReviewFinding(2, "2 回目の新規", {
    first_review_id: 2,
    first_review_number: 2,
    entries: [{ id: 4, review_id: 2, review_number: 2, kind: "reported", note: null, actor: "ai", created_at: "2026-12-01T02:05:00Z" }],
  });
  const manual = makeTaskReviewFinding(3, "手動登録", {
    first_review_id: null,
    first_review_number: null,
    entries: [{ id: 5, review_id: null, review_number: null, kind: "reported", note: null, actor: "user", created_at: "2026-12-01T03:00:00Z" }],
  });
  assert.deepEqual(findingsInReview([f1, f2, manual], 1).map((f) => f.id), [1]);
  assert.deepEqual(findingsInReview([f1, f2, manual], 2).map((f) => f.id), [1, 2]);
  assert.deepEqual(standaloneFindings([f1, f2, manual]).map((f) => f.id), [3]);
});
