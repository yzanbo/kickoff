import assert from "node:assert/strict";
import { test } from "vitest";
import { makeTaskReviewFinding } from "@shared/tasks/testing";
import { fixButtonNoteOf, fixListOf } from "./taskReviewsModel";

test("fixListOf: 直す指摘だけを指摘の並びで、題と数えている回（再指摘ならその回）・部分・まだ答えていないかを添える。回のないものは手動登録", () => {
  const reported = { id: 100, review_id: 2, review_side: "impl" as const, review_number: 1, kind: "reported" as const, note: null, actor: "ai" as const, created_at: "2026-12-01T00:30:00Z" };
  const findings = [
    makeTaskReviewFinding(10, "境界値", { selected_for_fix: true, entries: [reported] }),
    makeTaskReviewFinding(11, "直さない", { entries: [reported] }),
    makeTaskReviewFinding(12, "仕様の書き方", {
      part: "spec",
      selected_for_fix: true,
      needs_human: true,
      question: "どちらを直しますか",
      options: [{ text: ".md", recommended: false }],
      entries: [reported, { ...reported, id: 101, review_id: 3, review_number: 2, kind: "reopened" }],
    }),
    makeTaskReviewFinding(13, "手で足した", { side: "spec", part: null, selected_for_fix: true, entries: [{ ...reported, review_id: null, review_side: null, review_number: null, actor: "user" }] }),
  ];
  assert.deepEqual(fixListOf("impl_review_checking", findings, [13, 10, 12]), [
    { id: 10, title: "境界値", where: "実装後レビュー 1 回目・コード" },
    { id: 12, title: "仕様の書き方", where: "実装後レビュー 2 回目・仕様・まだ答えていない" },
    { id: 13, title: "手で足した", where: "手動登録" },
  ]);
  // 仕様側の指摘は、仕様へ戻ると、仕様レビューで挙がった回を出す
  const again = makeTaskReviewFinding(14, "仕様の抜け", { side: "spec", part: null, entries: [{ ...reported, review_id: 1, review_side: "spec" }, { ...reported, kind: "reopened" }] });
  assert.deepEqual(
    (["impl_review_checking", "spec_review_checking"] as const).map((state) => fixListOf(state, [again], [14])[0]?.where),
    ["実装後レビュー 1 回目", "仕様レビュー 1 回目"],
  );
});

test("fixButtonNoteOf: 直すボタンのポップオーバーの説明（仕様修正開始は仕様書と設計書だけを直す・実装後レビュー指摘を直すは修正ステップを書いてから）", () => {
  assert.equal(fixButtonNoteOf("spec_fix", 2), "☑ の付いた仕様側の 2 件の指摘だけを、仕様書（設計書があれば、食い違う所も）を直して修正します（コードは変えません）。");
  assert.equal(fixButtonNoteOf("review_fix", 3), "☑ の付いた 3 件の指摘から修正ステップを書いて、修正します。");
});
