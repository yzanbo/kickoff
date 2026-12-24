import assert from "node:assert/strict";
import { test } from "vitest";
import { sideCountsOf } from "@shared/tasks/findingHome";
import type { ReviewSide, TaskReviewFinding, TaskReviewFindingEntry } from "@shared/tasks/reviews";
import { makeTaskDetail, makeTaskReview, makeTaskReviewFinding, makeTaskReviewViewpoint, makeTaskSummary } from "@shared/tasks/testing";
import type { TaskDetail, TaskSummary } from "@shared/tasks/types";
import { checkedLabelOf, reviewRoundCountLabel, reviewRoundTitle, reviewSectionViewOf, splitDoneFindings } from "./reviewSectionModel";

const checked = { checked_at: "2026-12-01T00:00:00Z", checked_by: "ai" as const };
/** 回で挙がった経緯（回は「側・記録の ID・番号」で。null = 手動登録） */
const raised = (round: [ReviewSide, number, number] | null, kind: "reported" | "reopened" = "reported"): TaskReviewFindingEntry => ({
  id: 1,
  review_id: round?.[1] ?? null,
  review_side: round?.[0] ?? null,
  review_number: round?.[2] ?? null,
  kind,
  note: null,
  actor: "ai",
  created_at: "2026-12-01T00:30:00Z",
});
const detailOf = (task: Partial<TaskSummary>, rest: Partial<TaskDetail>) => makeTaskDetail(1, { task: makeTaskSummary(1, task), ...rest });
const viewOf = (detail: TaskDetail, side: ReviewSide, hasFiles: boolean | null = false) =>
  reviewSectionViewOf(detail, side, sideCountsOf(detail.task.state, detail.findings, detail.fix_target_ids)[side], hasFiles);

test("レビューの見出しと数: 状態を添え（完了は添えない）、観点のチェックと指摘の数（完了した回は固めた件数）", () => {
  assert.deepEqual(
    (["completed", "in_progress", "interrupted", "closed"] as const).map((status) => reviewRoundTitle({ side: "impl", review_number: 2, status })),
    ["実装後レビュー 2 回目", "実装後レビュー 2 回目（進行中）", "実装後レビュー 2 回目（中断中）", "実装後レビュー 2 回目（中断して閉じた）"],
  );
  assert.equal(reviewRoundTitle({ side: "spec", review_number: 1, status: "completed" }), "仕様レビュー 1 回目");
  const points = [makeTaskReviewViewpoint(1, "a", checked), makeTaskReviewViewpoint(2, "b"), makeTaskReviewViewpoint(3, "c", checked), makeTaskReviewViewpoint(4, "d")];
  assert.equal(reviewRoundCountLabel({ status: "in_progress", finding_count: null }, points, 0), "観点 2/4・指摘 0 件");
  assert.equal(reviewRoundCountLabel({ status: "completed", finding_count: 3 }, [], 1), "観点 0/0・指摘 3 件");
  assert.equal(reviewRoundCountLabel({ status: "completed", finding_count: null }, [], 1), "観点 0/0・指摘数の記録なし");
});

test("その側の回だけを新しく始めた順に並べ、まだ終えていない回を開く。実装後レビューは部分（コード・仕様）ごとに観点と指摘を分ける", () => {
  const reviews = [
    makeTaskReview(1, { side: "spec", finding_count: 0 }),
    makeTaskReview(2, { review_number: 1, finding_count: 2 }),
    makeTaskReview(3, { review_number: 2, status: "interrupted", finding_count: null, completed_at: null }),
  ];
  const viewpoints = [
    makeTaskReviewViewpoint(1, "仕様の抜け", { review_id: 1, part: null }),
    makeTaskReviewViewpoint(2, "境界値", { review_id: 3, part: "code", ...checked }),
    makeTaskReviewViewpoint(3, "仕様との一致", { review_id: 3, part: "spec" }),
  ];
  const findings = [
    makeTaskReviewFinding(10, "問題 1", { entries: [raised(["impl", 2, 1])] }),
    makeTaskReviewFinding(11, "問題 2", { part: "spec", needs_human: true, question: "どちらを直しますか", entries: [raised(["impl", 2, 1])] }),
    makeTaskReviewFinding(20, "手動", { entries: [raised(null)] }),
    makeTaskReviewFinding(21, "仕様に手動", { side: "spec", part: null, entries: [raised(null)] }),
  ];
  const detail = detailOf({ state: "impl_review_waiting" }, { reviews, viewpoints, findings });
  const impl = viewOf(detail, "impl");
  assert.deepEqual(
    impl.rounds.map((r) => [r.title, r.countLabel, r.unansweredLabel, r.defaultOpen, r.groups.map((g) => [g.head, g.viewpoints.map((v) => v.id), g.findings.map((f) => f.finding.id)])]),
    [
      [
        "実装後レビュー 2 回目（中断中）",
        "観点 1/2・指摘 0 件",
        null,
        true,
        [
          ["コード", [2], []],
          ["仕様", [3], []],
        ],
      ],
      [
        "実装後レビュー 1 回目",
        "観点 0/0・指摘 2 件",
        "まだ答えていない 人の判断が要る 1 件",
        false,
        [
          ["コード", [], [10]],
          ["仕様", [], [11]],
        ],
      ],
    ],
  );
  assert.deepEqual(impl.standalone.map((f) => f.id), [20]);
  const spec = viewOf(detail, "spec");
  assert.deepEqual(
    spec.rounds.map((r) => [r.title, r.defaultOpen, r.groups.map((g) => [g.head, g.viewpoints.map((v) => v.id)])]),
    [["仕様レビュー 1 回目", true, [[null, [1]]]]],
  );
  assert.deepEqual(spec.standalone.map((f) => f.id), [21]);
});

test("もう一度挙がった指摘は最後の回だけで数え、前の回には行き先を添えて後ろに残す。部分のない仕様側の指摘は「仕様」に並べる", () => {
  const reviews = [makeTaskReview(1, { side: "spec", review_number: 1 }), makeTaskReview(2, { side: "spec", review_number: 2 }), makeTaskReview(3, { review_number: 1 })];
  const spec = (id: number, entries: TaskReviewFindingEntry[]): TaskReviewFinding => makeTaskReviewFinding(id, `指摘 ${id}`, { side: "spec", part: null, selected_for_fix: true, entries });
  const findings = [
    spec(1, [raised(["spec", 1, 1]), raised(["spec", 2, 2], "reopened")]),
    spec(2, [raised(["spec", 1, 1]), raised(["impl", 3, 1], "reopened")]),
    spec(3, [raised(["spec", 1, 1])]),
    spec(4, [raised(null), raised(["impl", 3, 1], "reopened")]),
  ];
  const rows = (state: TaskSummary["state"], side: ReviewSide) =>
    viewOf(detailOf({ state }, { reviews, findings }), side).rounds.map((r) => [r.title, r.checkedLabel, r.groups.flatMap((g) => g.findings.map((f) => `${g.head ?? ""}${f.finding.id}${f.movedTo === null ? "" : ` ${f.movedTo}`}`))]);
  assert.deepEqual(rows("impl_review_checking", "spec"), [
    ["仕様レビュー 2 回目", "☑ 1 件", ["1"]],
    ["仕様レビュー 1 回目", "☑ 1 件", ["3", "1 2 回目へ", "2 実装後レビューへ"]],
  ]);
  assert.deepEqual(rows("impl_review_checking", "impl"), [["実装後レビュー 1 回目", "☑ 2 件", ["仕様2", "仕様4"]]]);
  // 仕様へ戻ると、仕様側の指摘は仕様レビューで数える（仕様レビューで挙がっていなければ手動登録の指摘）
  assert.deepEqual(rows("spec_review_checking", "impl"), [["実装後レビュー 1 回目", null, ["仕様2 仕様レビューへ", "仕様4 仕様レビューへ"]]]);
  assert.deepEqual(viewOf(detailOf({ state: "spec_review_checking" }, { reviews, findings }), "spec").standalone.map((f) => f.id), [4]);
});

test("☑ の数と、直す範囲の ☑ がある回を開く: 未対応の ☑ だけを数え、古い回でも直す範囲の ☑ があれば開く（範囲の外の ☑ では開かない）", () => {
  assert.equal(checkedLabelOf([makeTaskReviewFinding(1, "a", { selected_for_fix: true }), makeTaskReviewFinding(2, "b", { status: "fixed", selected_for_fix: true })]), "☑ 1 件");
  assert.equal(checkedLabelOf([makeTaskReviewFinding(1, "a")]), null);
  const reviews = [makeTaskReview(2, { review_number: 1 }), makeTaskReview(3, { review_number: 2 })];
  const findings = [makeTaskReviewFinding(11, "境界値", { selected_for_fix: true, entries: [raised(["impl", 2, 1])] })];
  const opens = (state: TaskSummary["state"]) => viewOf(detailOf({ state }, { reviews, findings }), "impl").rounds.map((r) => r.defaultOpen);
  assert.deepEqual(opens("impl_review_checking"), [true, true]);
  assert.deepEqual(opens("spec_review_checking"), [true, false]);
});

test("splitDoneFindings: 残り（ほかへ移った未対応も）と、済んだ指摘（修正済み・見送り）に、並びを変えずに分ける", () => {
  const row = (id: number, status: TaskReviewFinding["status"], movedTo: string | null = null) => ({ finding: makeTaskReviewFinding(id, "a", { status }), movedTo });
  const { left, done } = splitDoneFindings([row(1, "fixed"), row(2, "open"), row(3, "wont_fix"), row(4, "open", "2 回目へ"), row(5, "fixed", "2 回目へ")]);
  assert.deepEqual([left.map((f) => f.finding.id), done.map((f) => f.finding.id)], [
    [2, 4],
    [1, 3, 5],
  ]);
});

test("見出しの右の文: 修正中はその欄の直す指摘の進み、レビュー中は観点の進み、ほかは未対応の数（残っていれば黄色）", () => {
  const reviews = [makeTaskReview(1), makeTaskReview(2, { review_number: 2, status: "in_progress", completed_at: null })];
  const viewpoints = [makeTaskReviewViewpoint(1, "a", { review_id: 2, ...checked }), makeTaskReviewViewpoint(2, "b", { review_id: 2 })];
  const findings = [
    makeTaskReviewFinding(1, "直した", { status: "fixed" }),
    makeTaskReviewFinding(2, "残り", { selected_for_fix: true }),
    makeTaskReviewFinding(3, "仕様の残り", { side: "spec", part: null, entries: [raised(null)] }),
  ];
  const note = (state: TaskSummary["state"], side: ReviewSide, rest: Partial<TaskDetail> = {}) =>
    viewOf(detailOf({ state, review_started: true }, { reviews, viewpoints, findings, fix_target_ids: [1, 2], ...rest }), side).note;
  assert.deepEqual(note("impl_review_fixing", "impl"), { text: "対応済み 1/2", tone: "plain" });
  // 修正済みになっても、直す指摘の進みのまま
  assert.deepEqual(note("impl_review_fixed", "impl"), { text: "対応済み 1/2", tone: "plain" });
  // 直す対象に選ばなかった未対応が残っていれば、その数を前に出して黄色に
  const extra = makeTaskReviewFinding(4, "選ばなかった");
  assert.deepEqual(note("impl_review_fixing", "impl", { findings: [...findings, extra] }), { text: "未対応 1・対応済み 1/2", tone: "warn" });
  // 直す指摘に入っていない側は、修正中も未対応の数のまま
  assert.deepEqual(note("impl_review_fixing", "spec"), { text: "未対応 1", tone: "warn" });
  assert.deepEqual(note("impl_reviewing", "impl"), { text: "観点 1/2・未対応 1", tone: "warn" });
  assert.deepEqual(note("impl_reviewing", "impl", { findings: [] }), { text: "観点 1/2", tone: "plain" });
  assert.deepEqual(note("impl_review_checking", "impl", { findings: [] }), { text: "未対応 0", tone: "plain" });
  // 取消のタスクでは、もう直さないので色を付けない
  assert.deepEqual(note("cancelled", "impl"), { text: "未対応 1", tone: "plain" });
  // 観点がまだ書かれていなければ「観点 0/0」とは出さない
  assert.deepEqual(note("impl_reviewing", "impl", { viewpoints: [] }), { text: "未対応 1", tone: "warn" });
});

test("中身の様子: 終えた回があれば、ファイルが読めていなくても済みと言える。回も指摘もなければファイルの有無で決め、読めていなければ分からない", () => {
  const none = detailOf({ state: "implementing" }, {});
  for (const hasFiles of [true, false, null]) {
    const { filled, finished } = viewOf(none, "impl", hasFiles).facts;
    assert.deepEqual([filled, finished], [hasFiles, hasFiles]);
  }
  const closed = detailOf({ state: "implementing" }, { reviews: [makeTaskReview(1, { status: "closed" })] });
  // 中断しただけの回しかなければ、ファイルがあっても済みとは言わない
  assert.deepEqual(viewOf(closed, "impl", true).facts, { filled: true, finished: false, left: 0, fixing: false });
  assert.equal(viewOf(detailOf({ state: "implementing" }, { reviews: [makeTaskReview(1)] }), "impl", null).facts.finished, true);
  const fixing = detailOf({ state: "impl_review_fixing" }, { findings: [makeTaskReviewFinding(1, "a", { selected_for_fix: true })], fix_target_ids: [1] });
  assert.equal(viewOf(fixing, "impl").facts.fixing, true);
});

test("レビュー中で、その側の回が始まる前は waiting", () => {
  const waiting = detailOf({ state: "spec_reviewing", review_started: false }, {});
  assert.deepEqual([viewOf(waiting, "spec").waiting, viewOf(waiting, "impl").waiting], [true, false]);
  assert.equal(viewOf(detailOf({ state: "impl_reviewing", review_started: true }, {}), "impl").waiting, false);
});
