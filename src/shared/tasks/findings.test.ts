import assert from "node:assert/strict";
import { test } from "vitest";
import {
  answerHeadOf,
  answerTextOf,
  checkAllViewOf,
  checkedFixIdsOf,
  currentFixRecordOf,
  findingCountsOf,
  fixEntryCheckOf,
  fixingSideOf,
  fixScopeOf,
  NO_FINDINGS_TO_FIX,
  noFindingsLabelOf,
  ONLY_UNANSWERED_TO_FIX,
  resolutionHeadOf,
  sideOfPhase,
  unansweredLabelOf,
} from "./findings";
import { makeTaskReviewFinding } from "./testing";

const at = "2026-12-01T00:00:00Z";

test("直す範囲: 大グループが仕様のあいだは仕様側だけ、ほか（完了・取消も）は両方の側。手動登録の側も大グループで決まる", () => {
  assert.deepEqual(fixScopeOf("spec_review_checking"), ["spec"]);
  assert.deepEqual(fixScopeOf("spec_writing"), ["spec"]);
  assert.deepEqual(fixScopeOf("impl_review_checking"), ["spec", "impl"]);
  assert.deepEqual(fixScopeOf("implementing"), ["spec", "impl"]);
  assert.deepEqual(fixScopeOf("done"), ["spec", "impl"]);
  assert.deepEqual([sideOfPhase("spec"), sideOfPhase("impl"), sideOfPhase("review"), sideOfPhase("cancelled")], ["spec", "impl", "impl", "impl"]);
  assert.deepEqual(
    (["spec_review_fixing", "impl_review_fix_step_writing", "impl_review_fixing", "impl_review_fixed", "spec_review_checking"] as const).map(fixingSideOf),
    ["spec", "impl", "impl", null, null],
  );
});

test("fixEntryCheckOf: 範囲の ☑ があればそのまま、0 件なら範囲の未対応に付ける（答えのない人の判断が要る指摘は除く）。付けるものがなければ断る", () => {
  const spec = makeTaskReviewFinding(1, "仕様側", { side: "spec", part: null });
  const impl = makeTaskReviewFinding(2, "実装側");
  const asked = makeTaskReviewFinding(3, "答えのない問い", { side: "spec", part: null, needs_human: true });
  const answered = makeTaskReviewFinding(4, "答えた問い", { needs_human: true, answer: { kind: "option", option: 0, text: null, via: "screen", answered_at: at } });
  // 仕様レビュー修正中は仕様側だけ。実装側に ☑ があっても、仕様側の ☑ が 0 件なら仕様側に付ける
  assert.deepEqual(fixEntryCheckOf("spec_review_fixing", [spec, { ...impl, selected_for_fix: true }, asked]), { kind: "check", ids: [1] });
  // 実装後レビュー修正ステップ作成は両方の側
  assert.deepEqual(fixEntryCheckOf("impl_review_fix_step_writing", [spec, impl, asked, answered]), { kind: "check", ids: [1, 2, 4] });
  assert.deepEqual(fixEntryCheckOf("impl_review_fixing", [{ ...asked, selected_for_fix: true }, impl]), { kind: "keep" });
  assert.deepEqual(fixEntryCheckOf("spec_review_fixing", [asked]), { kind: "refuse", reason: ONLY_UNANSWERED_TO_FIX });
  // 見送り・修正済みは数えない。範囲の外の未対応も数えない
  assert.deepEqual(fixEntryCheckOf("spec_review_fixing", [impl, { ...spec, status: "wont_fix" }]), { kind: "refuse", reason: NO_FINDINGS_TO_FIX });
});

test("checkAllViewOf: 範囲の未対応をまとめて付ける（仕様と設計の大グループは名前に仕様レビュー）。全部付いていれば外すボタン、未対応がなければ出さない", () => {
  const spec = makeTaskReviewFinding(1, "仕様側", { side: "spec", part: null });
  const impl = makeTaskReviewFinding(2, "実装側");
  assert.deepEqual(checkAllViewOf("spec_review_checking", [spec, impl]), { label: "仕様レビューの未対応をすべてチェック（1）", count: 1, allChecked: false });
  assert.deepEqual(checkAllViewOf("impl_review_checking", [spec, impl]), { label: "未対応をすべてチェック（2）", count: 2, allChecked: false });
  // 仕様の大グループでは、実装側の ☑ が外れていても範囲の外なので見ない
  assert.deepEqual(checkAllViewOf("spec_review_checking", [{ ...spec, selected_for_fix: true }, impl]), { label: "チェックをすべて外す", count: 1, allChecked: true });
  // 設計も仕様側（設計のあいだに書くのは仕様書と設計書だけ）
  assert.deepEqual(checkAllViewOf("design_checking", [spec, impl]), checkAllViewOf("spec_review_checking", [spec, impl]));
  assert.equal(checkAllViewOf("impl_review_checking", [{ ...impl, status: "fixed" }]), null);
});

test("noFindingsLabelOf: 確認の状態で直す範囲の未対応が 0 件のときだけ。ほかの状態では出さない", () => {
  assert.equal(noFindingsLabelOf("spec_review_checking", 0), "仕様レビュー指摘なし");
  assert.equal(noFindingsLabelOf("impl_review_checking", 0), "実装後レビュー指摘なし");
  assert.equal(noFindingsLabelOf("impl_review_checking", 1), null);
  assert.equal(noFindingsLabelOf("impl_review_fixed", 0), null);
});

test("findingCountsOf: 直す範囲の未対応と、修正の記録の分母（☑ が付いているか直し終えた対象）・分子（直し終えた対象）を数える", () => {
  const findings = [
    makeTaskReviewFinding(1, "☑ の未対応", { selected_for_fix: true }),
    makeTaskReviewFinding(2, "直した", { status: "fixed" }),
    makeTaskReviewFinding(3, "見送った", { status: "wont_fix" }),
    makeTaskReviewFinding(4, "☑ を外した未対応"),
    makeTaskReviewFinding(5, "記録の外の未対応・仕様側", { side: "spec", part: null }),
  ];
  const targets = new Set([1, 2, 3, 4]);
  assert.deepEqual(findingCountsOf("impl_review_fixing", findings, targets), { open: 3, total: 5, scopeOpen: 3, fixTotal: 3, fixDone: 2 });
  // 仕様の大グループの直す範囲は仕様側だけ。記録がなければ分母・分子は 0
  assert.deepEqual(findingCountsOf("spec_review_checking", findings, null), { open: 3, total: 5, scopeOpen: 1, fixTotal: 0, fixDone: 0 });
});

test("currentFixRecordOf: その側のいちばん新しい記録が、終えた同じ側のいちばん新しいレビューより後に作ったものなら続ける", () => {
  const records = [
    { id: 1, side: "impl" as const, created_at: "2026-12-01T01:00:00Z" },
    { id: 2, side: "spec" as const, created_at: "2026-12-01T03:00:00Z" },
    { id: 3, side: "impl" as const, created_at: "2026-12-01T02:00:00Z" },
  ];
  assert.equal(currentFixRecordOf(records, "impl", "2026-12-01T01:30:00Z")?.id, 3);
  assert.equal(currentFixRecordOf(records, "impl", null)?.id, 3);
  assert.equal(currentFixRecordOf(records, "impl", "2026-12-01T02:30:00Z"), undefined);
  assert.equal(currentFixRecordOf(records, "spec", "2026-12-01T02:30:00Z")?.id, 2);
  assert.equal(currentFixRecordOf([], "spec", null), undefined);
});

test("答えの見せ方: 選んだ選択肢・そのほか・直さない、チャットの答えには場所を添え、見送り理由はどこから来たかを添える", () => {
  const f = makeTaskReviewFinding(1, "問い", { needs_human: true, options: [{ text: "A で直す", recommended: true }], skip_reason: "困らないため" });
  assert.equal(answerTextOf(f, { kind: "option", option: 0, text: null }), "A で直す");
  assert.equal(answerTextOf(f, { kind: "option", option: 5, text: null }), "選択肢 6");
  assert.equal(answerTextOf(f, { kind: "other", option: null, text: "B で直す" }), "そのほか: B で直す");
  assert.equal(answerTextOf(f, { kind: "skip", option: null, text: null }), "直さない: 困らないため");
  assert.equal(answerTextOf({ ...f, skip_reason: null }, { kind: "skip", option: null, text: null }), "直さない");
  assert.deepEqual([answerHeadOf({ via: "chat" }), answerHeadOf({ via: "screen" })], ["答え（チャットで）", "答え"]);

  const answer = (kind: "skip" | "other", via: "chat" | "screen", text: string | null = null) => ({ kind, option: null, text, via, answered_at: at });
  assert.equal(resolutionHeadOf({ status: "fixed", resolution: "直した", answer: null }), "修正内容");
  assert.equal(resolutionHeadOf({ status: "wont_fix", resolution: "困らないため", answer: answer("skip", "chat") }), "見送り理由（チャットで）");
  assert.equal(resolutionHeadOf({ status: "wont_fix", resolution: "困らないため", answer: answer("skip", "screen") }), "見送り理由");
  assert.equal(resolutionHeadOf({ status: "wont_fix", resolution: "このままでいい", answer: answer("other", "screen", "このままでいい") }), "見送り理由（そのほかの答え）");
  assert.equal(resolutionHeadOf({ status: "wont_fix", resolution: "人が書いた理由", answer: answer("other", "screen", "このままでいい") }), "見送り理由");
});

test("unansweredLabelOf: 未対応のまだ答えていない人の判断が要る指摘だけを数える", () => {
  const asked = makeTaskReviewFinding(1, "問い", { needs_human: true });
  assert.equal(unansweredLabelOf([asked, { ...asked, id: 2 }, { ...asked, id: 3, status: "wont_fix" }, makeTaskReviewFinding(4, "任せる")]), "まだ答えていない 人の判断が要る 2 件");
  assert.equal(unansweredLabelOf([{ ...asked, answer: { kind: "other", option: null, text: "x", via: "chat", answered_at: at } }]), null);
});

test("checkedFixIdsOf: 直すボタンは直す範囲の ☑ の付いた未対応だけを直す（仕様の大グループは仕様側だけ。修正済みは ☑ が残っていても数えない）", () => {
  const findings = [
    makeTaskReviewFinding(1, "実装・☑", { selected_for_fix: true }),
    makeTaskReviewFinding(2, "仕様・☑", { side: "spec", part: null, selected_for_fix: true }),
    makeTaskReviewFinding(3, "実装・☑ なし"),
    makeTaskReviewFinding(4, "修正済み", { status: "fixed", selected_for_fix: true }),
  ];
  assert.deepEqual(checkedFixIdsOf("impl_review_checking", findings), [1, 2]);
  assert.deepEqual(checkedFixIdsOf("spec_review_checking", findings), [2]);
  assert.deepEqual(checkedFixIdsOf("spec_review_checking", findings.slice(2)), []);
});
