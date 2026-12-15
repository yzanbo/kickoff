import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { makeWorktree } from "@shared/foundation/testing/data";
import { makeTaskDetail, makeTaskReview, makeTaskReviewFinding, makeTaskSummary } from "@shared/tasks/testing";
import { fixChatWorkplaceNoticeOf, fixTargetOf, fixWorkplaceStateOf, reviewFindingCountLabel, reviewSectionSummaryOf, reviewsViewOf } from "./taskReviewsModel";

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
