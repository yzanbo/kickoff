// 指摘を数える欄: 最後に挙がった回・仕様へ戻ったとき・手動登録・回の記録が消えたとき。両側の合計がタスク全体の件数と同じになること
import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_STATES } from "@shared/chat/chatTask";
import { findingHomeOf, sideCountsOf } from "./findingHome";
import { findingCountsOf } from "./findings";
import type { FindingEntryKind, ReviewSide, TaskReviewFindingEntry } from "./reviews";
import { makeTaskReviewFinding } from "./testing";

/** 経緯の 1 件（回は「側と記録の ID」で。null = 回に付かない・回の記録が消えた） */
const entry = (kind: FindingEntryKind, round: [ReviewSide, number] | null): TaskReviewFindingEntry => ({
  id: 1,
  review_id: round?.[1] ?? null,
  review_side: round?.[0] ?? null,
  review_number: round?.[1] ?? null,
  kind,
  note: null,
  actor: "ai",
  created_at: "2026-12-01T00:00:00Z",
});
const finding = (id: number, side: ReviewSide, entries: TaskReviewFindingEntry[]) => makeTaskReviewFinding(id, `指摘 ${id}`, { side, part: side === "spec" ? null : "code", entries });

test("最後に挙がった回で数える（修正・答えの経緯と、消えた回の記録は数えない）。どの回でも挙がっていなければ、その側の手動登録の指摘", () => {
  const home = (side: ReviewSide, ...entries: TaskReviewFindingEntry[]) => findingHomeOf(finding(1, side, entries), "impl_review_checking");
  assert.deepEqual(home("impl", entry("reported", ["impl", 3])), { side: "impl", reviewId: 3 });
  assert.deepEqual(home("impl", entry("reported", ["impl", 3]), entry("fixed", null), entry("reopened", ["impl", 4]), entry("answered", null)), { side: "impl", reviewId: 4 });
  // レビューの外で未対応に戻したものは、前に挙がった回のまま
  assert.deepEqual(home("impl", entry("reported", ["impl", 3]), entry("fixed", null), entry("reopened", null)), { side: "impl", reviewId: 3 });
  assert.deepEqual(home("impl", entry("reported", null)), { side: "impl", reviewId: null });
  assert.deepEqual(home("spec", entry("reported", null)), { side: "spec", reviewId: null });
});

test("仕様側の指摘が実装後レビューで再び挙がったら実装後レビューで数え、仕様か設計へ戻ったら仕様レビューで最後に挙がった回（なければ手動登録）で数える", () => {
  const again = finding(1, "spec", [entry("reported", ["spec", 1]), entry("reopened", ["spec", 2]), entry("reopened", ["impl", 5])]);
  assert.deepEqual(findingHomeOf(again, "impl_review_checking"), { side: "impl", reviewId: 5 });
  assert.deepEqual(findingHomeOf(again, "spec_review_checking"), { side: "spec", reviewId: 2 });
  assert.deepEqual(findingHomeOf(again, "design_writing"), { side: "spec", reviewId: 2 });
  assert.deepEqual(findingHomeOf(finding(2, "spec", [entry("reported", null), entry("reopened", ["impl", 5])]), "spec_writing"), { side: "spec", reviewId: null });
  // 実装側の指摘は、仕様へ戻っても実装後レビューのまま（仕様の修正では直さない）
  assert.deepEqual(findingHomeOf(finding(3, "impl", [entry("reported", ["impl", 5])]), "spec_review_checking"), { side: "impl", reviewId: 5 });
  // 仕様レビューの間に未対応へ戻して、仕様レビューの回が付いても同じ
  assert.deepEqual(findingHomeOf(finding(4, "impl", [entry("reported", ["impl", 5]), entry("reopened", ["spec", 6])]), "spec_review_checking"), { side: "impl", reviewId: 5 });
  assert.deepEqual(findingHomeOf(finding(5, "impl", [entry("reported", null), entry("reopened", ["spec", 6])]), "spec_review_checking"), { side: "impl", reviewId: null });
});

test("欄ごとの数は、どの状態でも、両側を足すとタスク全体の件数と同じ。修正の進みは、対象のうち ☑ の未対応と直し終えたもの", () => {
  const findings = [
    { ...finding(1, "spec", [entry("reported", ["spec", 1])]), selected_for_fix: true },
    { ...finding(2, "spec", [entry("reported", ["spec", 1]), entry("reopened", ["impl", 2])]), status: "fixed" as const },
    { ...finding(3, "impl", [entry("reported", ["impl", 2])]), status: "wont_fix" as const },
    { ...finding(4, "impl", [entry("reported", ["impl", 2])]), needs_human: true },
    finding(5, "spec", [entry("reported", null)]),
  ];
  const targets = [1, 2, 3, 4];
  assert.deepEqual(sideCountsOf("impl_review_fixing", findings, targets), {
    spec: { open: 2, total: 2, fixTotal: 1, fixDone: 0, unanswered: 0 },
    impl: { open: 1, total: 3, fixTotal: 2, fixDone: 2, unanswered: 1 },
  });
  for (const state of TASK_STATES) {
    const { spec, impl } = sideCountsOf(state, findings, targets);
    const all = findingCountsOf(state, findings, new Set(targets));
    assert.deepEqual([spec.open + impl.open, spec.total + impl.total, spec.fixTotal + impl.fixTotal, spec.fixDone + impl.fixDone], [all.open, all.total, all.fixTotal, all.fixDone], state);
  }
});
