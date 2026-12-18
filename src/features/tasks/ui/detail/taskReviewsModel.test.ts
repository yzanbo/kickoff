import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { makeWorktree } from "@shared/foundation/testing/data";
import { makeTaskDetail, makeTaskReview, makeTaskReviewFinding, makeTaskReviewViewpoint, makeTaskSummary } from "@shared/tasks/testing";
import {
  checkedFixIdsOf,
  fixChatWorkplaceNoticeOf,
  fixProgressLabelOf,
  fixTargetOf,
  fixWorkplaceStateOf,
  reviewRoundCountLabel,
  reviewRoundTitle,
  reviewSectionSummaryOf,
  reviewsViewOf,
} from "./taskReviewsModel";

const checked = { checked_at: "2026-12-01T00:00:00Z", checked_by: "ai" as const };

test("reviewSectionSummaryOf: 側ごとのレビュー完了回数（まだしていない側は出さない）と未対応/全件数。ファイルだけなら記録なし", () => {
  const counts = { open_findings_count: 1, total_findings_count: 3 };
  const reviews = [makeTaskReview(1), makeTaskReview(2), makeTaskReview(3, { side: "spec", review_number: 1 }), makeTaskReview(4, { side: "spec", review_number: 2, status: "closed" })];
  assert.deepEqual(reviewSectionSummaryOf(counts, reviews, 0), { completedLabel: "仕様レビュー完了 1 回・実装後レビュー完了 2 回", findingLabel: "未対応 1 / 全 3 件" });
  assert.equal(reviewSectionSummaryOf(counts, [makeTaskReview(1)], 0).completedLabel, "実装後レビュー完了 1 回");
  const none = { open_findings_count: 0, total_findings_count: 0 };
  assert.deepEqual(reviewSectionSummaryOf(none, [], 2), { completedLabel: "レビュー完了回数の記録なし", findingLabel: "指摘 0 件" });
  assert.equal(reviewSectionSummaryOf(none, [], 0).completedLabel, "レビュー完了 0 回");
});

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

test("reviewsViewOf: レビューを両側とも新しく始めた順に並べ、まだ終えていない回を開く。実装後レビューは部分（コード・仕様）ごとに観点と指摘を分ける", () => {
  const spec1 = makeTaskReview(1, { side: "spec", finding_count: 0 });
  const impl1 = makeTaskReview(2, { review_number: 1, finding_count: 2 });
  const impl2 = makeTaskReview(3, { review_number: 2, status: "interrupted", finding_count: null, completed_at: null });
  const viewpoints = [
    makeTaskReviewViewpoint(1, "仕様の抜け", { review_id: 1, part: null }),
    makeTaskReviewViewpoint(2, "境界値", { review_id: 3, part: "code", ...checked }),
    makeTaskReviewViewpoint(3, "仕様との一致", { review_id: 3, part: "spec" }),
  ];
  const f1 = makeTaskReviewFinding(10, "問題 1", {
    first_review_id: 2,
    entries: [{ id: 100, review_id: 2, review_side: "impl", review_number: 1, kind: "reported", note: null, actor: "ai", created_at: "2026-12-01T00:30:00Z" }],
  });
  const f2 = makeTaskReviewFinding(11, "問題 2", {
    first_review_id: 2,
    part: "spec",
    needs_human: true,
    question: "どちらを直しますか",
    options: [{ text: ".md を直す", recommended: true }],
    entries: [{ id: 101, review_id: 2, review_side: "impl", review_number: 1, kind: "reported", note: null, actor: "ai", created_at: "2026-12-01T00:31:00Z" }],
  });
  const manual = makeTaskReviewFinding(20, "手動", {
    first_review_id: null,
    first_review_side: null,
    first_review_number: null,
    entries: [{ id: 200, review_id: null, review_side: null, review_number: null, kind: "reported", note: null, actor: "user", created_at: "2026-12-01T00:00:00Z" }],
  });
  const detail = makeTaskDetail(1, { task: makeTaskSummary(1, { state: "impl_review_waiting" }), reviews: [spec1, impl1, impl2], viewpoints, findings: [f1, f2, manual] });
  const view = reviewsViewOf(detail, ["仕様レビュー.md"]);
  assert.deepEqual(
    view.rounds.map((r) => [r.title, r.countLabel, r.unansweredLabel, r.defaultOpen, r.groups.map((g) => [g.head, g.viewpoints.map((v) => v.id), g.findings.map((f) => f.id)])]),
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
      ["仕様レビュー 1 回目", "観点 0/1・指摘 0 件", null, false, [[null, [1], []]]],
    ],
  );
  assert.deepEqual(view.rounds[1]?.findings.map((f) => f.id), [10, 11]);
  assert.deepEqual(view.standalone.map((f) => f.id), [20]);
  assert.deepEqual(view.files, ["仕様レビュー.md"]);
  assert.equal(view.waiting, null);
  // まだ終えていない回がなければ、いちばん新しい回だけを開く
  assert.deepEqual(reviewsViewOf(makeTaskDetail(1, { reviews: [spec1, impl1] }), []).rounds.map((r) => r.defaultOpen), [true, false]);
});

test("reviewsViewOf: レビュー中で回が始まる前は、その側を waiting にする（始まれば null）", () => {
  const waiting = makeTaskDetail(1, { task: makeTaskSummary(1, { state: "spec_reviewing", review_started: false }) });
  assert.equal(reviewsViewOf(waiting, []).waiting, "spec");
  const started = makeTaskDetail(1, { task: makeTaskSummary(1, { state: "impl_reviewing", review_started: true }) });
  assert.equal(reviewsViewOf(started, []).waiting, null);
});

test("checkedFixIdsOf / fixProgressLabelOf: 直すボタンは直す範囲の ☑ の付いた未対応だけを直し、修正の状態では直す指摘の進みを出す", () => {
  const findings = [
    makeTaskReviewFinding(1, "実装・☑", { selected_for_fix: true }),
    makeTaskReviewFinding(2, "仕様・☑", { side: "spec", part: null, selected_for_fix: true }),
    makeTaskReviewFinding(3, "実装・☑ なし"),
    makeTaskReviewFinding(4, "修正済み", { status: "fixed", selected_for_fix: true }),
  ];
  assert.deepEqual(checkedFixIdsOf("impl_review_checking", findings), [1, 2]);
  assert.deepEqual(checkedFixIdsOf("spec_review_checking", findings), [2]);
  const progress = { fix_selected_total: 3, fix_selected_done: 1 };
  assert.equal(fixProgressLabelOf({ state: "spec_review_fixing", ...progress }), "直す指摘の進み: 1/3 件対応済み");
  assert.equal(fixProgressLabelOf({ state: "impl_review_fixing", ...progress }), "直す指摘の進み: 1/3 件対応済み");
  assert.equal(fixProgressLabelOf({ state: "impl_review_checking", ...progress }), null);
});

test("fixWorkplaceStateOf: レビュー時の作業場所が使えるなら既定にし、読み込み中は誤警告を出さず、使えない・不明なときは利用者に選択を促す", () => {
  const wt = makeWorktree("/wt/a", { branch: "task/0001-a" });
  const loadingWt = fixWorkplaceStateOf([makeTaskReview(1, { workplace_kind: "worktree", worktree_path: "/wt/a" })], undefined);
  assert.deepEqual([loadingWt.loading, loadingWt.defaultPath, loadingWt.notice], [true, null, null]);

  const loadingUnknown = fixWorkplaceStateOf([makeTaskReview(1, { workplace_kind: null })], undefined);
  assert.deepEqual([loadingUnknown.loading, loadingUnknown.defaultPath, loadingUnknown.notice], [true, null, null]);

  const ok = fixWorkplaceStateOf([makeTaskReview(1, { workplace_kind: "worktree", worktree_path: "/wt/a" })], [wt]);
  assert.equal(ok.loading, false);
  assert.equal(ok.defaultPath, "/wt/a");
  assert.equal(ok.notice, null);

  const mainOk = fixWorkplaceStateOf([makeTaskReview(1, { workplace_kind: "main" })], [wt]);
  assert.deepEqual([mainOk.loading, mainOk.defaultPath, mainOk.notice], [false, "main", null]);

  const missing = fixWorkplaceStateOf([makeTaskReview(1, { workplace_kind: "worktree", worktree_path: "/wt/gone" })], [wt]);
  assert.equal(missing.defaultPath, null);
  assert.match(missing.notice ?? "", /使えないため/);

  const unknown = fixWorkplaceStateOf([makeTaskReview(1, { workplace_kind: null })], [wt]);
  assert.equal(unknown.defaultPath, null);
  assert.match(unknown.notice ?? "", /記録されていないため/);
});

test("fixTargetOf / fixChatWorkplaceNoticeOf: レビュー時の作業場所と一致するチャットを既定にし、異なる・不明・利用不可時は注意を返す", () => {
  const wtA = makeWorktree("/wt/a", { branch: "task/0001-a" });
  const wtB = makeWorktree("/wt/b", { branch: "task/0001-b" });
  const mainChat = makeChat(1, { worktree_path: null });
  const wtAChat = makeChat(2, { worktree_path: "/wt/a" });
  const wtBChat = makeChat(3, { worktree_path: "/wt/b" });

  // レビュー時ワークツリーと一致するチャットが先頭でなくても既定に選ばれ、不一致が先頭でもそちらを選ばない
  const wpWtA = fixWorkplaceStateOf([makeTaskReview(1, { workplace_kind: "worktree", worktree_path: "/wt/a" })], [wtA, wtB]);
  assert.equal(fixTargetOf(null, [mainChat, wtAChat], wpWtA), 2);
  assert.equal(fixTargetOf(null, [mainChat, wtBChat], wpWtA), "new");
  assert.equal(fixTargetOf(1, [mainChat, wtAChat], wpWtA), 1);
  assert.equal(fixChatWorkplaceNoticeOf(wtAChat, wpWtA), null);
  assert.match(fixChatWorkplaceNoticeOf(mainChat, wpWtA) ?? "", /別の作業場所で動きます/);

  // レビュー時が本体なら本体のチャットを既定にし、ワークツリーチャット選択時は注意を出す
  const wpMain = fixWorkplaceStateOf([makeTaskReview(1, { workplace_kind: "main" })], [wtA]);
  assert.equal(fixTargetOf(null, [wtAChat, mainChat], wpMain), 1);
  assert.equal(fixTargetOf(null, [wtAChat], wpMain), "new");
  assert.equal(fixChatWorkplaceNoticeOf(mainChat, wpMain), null);
  assert.match(fixChatWorkplaceNoticeOf(wtAChat, wpMain) ?? "", /レビュー時の作業場所は本体です/);

  // 読み込み中は新しいチャット側にして、既存チャット注意を出さない
  const wpLoading = fixWorkplaceStateOf([makeTaskReview(1, { workplace_kind: "worktree", worktree_path: "/wt/a" })], undefined);
  assert.equal(fixTargetOf(null, [mainChat, wtAChat], wpLoading), "new");
  assert.equal(fixChatWorkplaceNoticeOf(mainChat, wpLoading), null);

  // 利用不可・記録なし（ワークツリーあり）は新しいチャットを既定にし、既存チャット選択時は案内を出す
  const wpMissing = fixWorkplaceStateOf([makeTaskReview(1, { workplace_kind: "worktree", worktree_path: "/wt/gone" })], [wtA]);
  assert.equal(fixTargetOf(null, [mainChat], wpMissing), "new");
  assert.match(fixChatWorkplaceNoticeOf(mainChat, wpMissing) ?? "", /使えないため/);

  const wpUnknown = fixWorkplaceStateOf([makeTaskReview(1, { workplace_kind: null })], [wtA]);
  assert.equal(fixTargetOf(null, [mainChat], wpUnknown), "new");
  assert.match(fixChatWorkplaceNoticeOf(mainChat, wpUnknown) ?? "", /記録されていないため/);
});
