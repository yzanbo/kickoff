import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_STATES } from "@shared/chat/chatTask";
import { makeTaskWait } from "./testing";
import { doneWaitsQuestion, endedWaitsText, isBeforeImpl, rowWaitTexts, startsImpl, startWaitsQuestion, waitLoopOf, waitPickBlock, waitsHeading } from "./waits";

const pending = makeTaskWait(126);
const cancelled = makeTaskWait(140, { state: "cancelled" });
const missing = makeTaskWait(9, { state: null, name: null });
const done = makeTaskWait(143, { state: "done" });

test("実装の前か: 全部の状態を分ける（状態を足したら、ここで前か後かを決める）", () => {
  assert.deepEqual(TASK_STATES.filter(isBeforeImpl), [
    "spec_writing",
    "spec_reviewing",
    "spec_review_checking",
    "spec_review_fixing",
    "spec_review_fixed",
    "design_writing",
    "design_checking",
    "impl_waiting",
  ]);
});

test("実装を新しく始めたか: 実装の前から、実装ステップ作成か実装中へ入ったときだけ（元に戻す・続き・進むは違う）", () => {
  assert.equal(startsImpl("design_checking", "impl_step_writing", "start"), true);
  assert.equal(startsImpl("spec_writing", "implementing"), true);
  assert.equal(startsImpl("impl_waiting", "implementing", "undo"), false);
  assert.equal(startsImpl("impl_step_writing", "implementing"), false);
  assert.equal(startsImpl("impl_review_checking", "implementing"), false);
  assert.equal(startsImpl("spec_writing", "design_writing"), false);
});

test("「次にやること」の文: 待つ側の状態と、残りの相手で変わる", () => {
  assert.equal(waitsHeading("design_checking", []), null);
  assert.equal(waitsHeading("done", [pending]), null);
  assert.equal(waitsHeading("design_checking", [pending, cancelled]), "実装は、次のタスクの完了を待っています。");
  assert.equal(waitsHeading("implementing", [pending, done]), "main に入れるのは、次のタスクの完了のあとです。");
  assert.equal(waitsHeading("implementing", [done]), "待っていたタスクは、すべて完了しました。");
  assert.equal(waitsHeading("implementing", [cancelled, done]), "待っていたタスクが取消になりました。待つのをやめるか、相手を選び直してください。");
  assert.equal(waitsHeading("implementing", [missing]), "待っていたタスクが見つかりません。待つのをやめるか、相手を選び直してください。");
});

test("確かめの文: 相手がなければ聞かない。取消・見つからない相手だけなら、来ない完了を待つようには書かない", () => {
  assert.equal(startWaitsQuestion([]), null);
  assert.equal(startWaitsQuestion([pending, cancelled]), "0126 がまだ完了していません。始めますか？");
  assert.equal(startWaitsQuestion([pending, cancelled], "chat"), "0126 の完了待ちです。始めますか？");
  assert.equal(startWaitsQuestion([cancelled], "chat"), startWaitsQuestion([cancelled]));
  assert.equal(startWaitsQuestion([cancelled]), "待っていた 0140 は取消になりました。始めますか？");
  assert.equal(startWaitsQuestion([missing, cancelled]), "待っていた 0140 は取消になりました。0009 は見つかりません。始めますか？");
  assert.equal(doneWaitsQuestion([]), null);
  assert.equal(doneWaitsQuestion([pending]), "待っているタスクがまだ完了していません。完了にしますか？");
  assert.equal(doneWaitsQuestion([missing]), "待っていた 0009 は見つかりません。完了にしますか？");
});

test("一覧の行の文: 取消・見つからない相手は分けて並べる", () => {
  assert.deepEqual(rowWaitTexts([]), []);
  assert.deepEqual(rowWaitTexts([missing, pending, cancelled]), ["0140 は取消になりました", "0009 は見つかりません", "0126 の完了待ち"]);
});

test("終わった知らせの文: 複数なら 1 つにまとめる", () => {
  assert.equal(endedWaitsText([{ number: 117 }]), "0117 の完了待ちが終わりました");
  assert.equal(endedWaitsText([{ number: 117 }, { number: 145 }, { number: 147 }, { number: 9 }]), "0117 ほか 3 件の完了待ちが終わりました");
});

test("待ち合い: 直接と、間に何件か挟むものの道を返す（輪になった古い記録があっても止まる）", () => {
  const edges = [
    { from: 126, to: 140 },
    { from: 140, to: 117 },
    { from: 140, to: 126 },
  ];
  assert.deepEqual(waitLoopOf(edges, 117, 126), [126, 140, 117]);
  assert.deepEqual(waitLoopOf(edges, 117, 140), [140, 117]);
  assert.equal(waitLoopOf(edges, 200, 126), null);
});

test("相手に選べない理由", () => {
  const edges = [
    { from: 126, to: 140 },
    { from: 140, to: 117 },
  ];
  const block = (number: number, state: (typeof TASK_STATES)[number] = "implementing") => waitPickBlock(117, { number, state }, edges);
  assert.equal(block(117), "自分自身は待てません");
  assert.equal(block(5, "done"), "もう完了しています");
  assert.equal(block(5, "cancelled"), "取消になっています");
  assert.equal(block(140), "0140 が 0117 を待つ記録が残っています");
  assert.equal(block(126), "0126 → 0140 → 0117 の順に待つ記録が残っています");
  assert.equal(block(5), null);
});
