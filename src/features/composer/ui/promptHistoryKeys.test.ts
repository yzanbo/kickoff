import assert from "node:assert/strict";
import { test } from "vitest";
import { historyMove, type HistoryInput } from "./promptHistoryKeys";

const prompts = ["新しい", "1行目\n2行目", "古い"];
const move = (input: Partial<HistoryInput> & Pick<HistoryInput, "direction">) => {
  const text = input.text ?? "";
  const caret = input.selectionStart ?? text.length;
  return historyMove({ prompts, index: -1, text, selectionStart: caret, selectionEnd: input.selectionEnd ?? caret, ...input });
};

test("古い方へ（↑）: 入力欄が空なら、いちばん新しい発言から古い方へ呼び出す。いちばん古い発言の先はない", () => {
  assert.deepEqual(move({ direction: "older" }), { index: 0, text: "新しい", caret: 3 });
  // 複数行の文は、続けて古い方へ動けるよう 1 行目の終わりにキャレットを置く
  assert.deepEqual(move({ direction: "older", index: 0, text: "新しい" }), { index: 1, text: "1行目\n2行目", caret: 3 });
  assert.deepEqual(move({ direction: "older", index: 1, text: "1行目\n2行目", selectionStart: 3 }), { index: 2, text: "古い", caret: 2 });
  assert.equal(move({ direction: "older", index: 2, text: "古い" }), null);
  assert.equal(historyMove({ direction: "older", prompts: [], index: -1, text: "", selectionStart: 0, selectionEnd: 0 }), null);
});

test("新しい方へ（↓）: 新しい方へ戻り、いちばん新しい発言を越えたら空の入力欄に戻す。呼び出していなければ何もしない", () => {
  assert.deepEqual(move({ direction: "newer", index: 2, text: "古い" }), { index: 1, text: "1行目\n2行目", caret: 7 });
  assert.deepEqual(move({ direction: "newer", index: 1, text: "1行目\n2行目" }), { index: 0, text: "新しい", caret: 3 });
  assert.deepEqual(move({ direction: "newer", index: 0, text: "新しい" }), { index: -1, text: "", caret: 0 });
  assert.equal(move({ direction: "newer" }), null);
});

test("複数行の文: 古い方へは 1 行目、新しい方へは最後の行にキャレットがあるときだけ履歴に使う（それ以外は普通のカーソル移動）", () => {
  const multi = { index: 1, text: "1行目\n2行目" };
  assert.equal(move({ direction: "older", ...multi, selectionStart: 5 }), null);
  assert.notEqual(move({ direction: "older", ...multi, selectionStart: 0 }), null);
  assert.equal(move({ direction: "newer", ...multi, selectionStart: 2 }), null);
  assert.notEqual(move({ direction: "newer", ...multi, selectionStart: 4 }), null);
});

test("書き換えた文・自分で書いた文・範囲を選んでいるときは、履歴に使わない", () => {
  assert.equal(move({ direction: "older", index: 0, text: "新しい！" }), null);
  assert.equal(move({ direction: "newer", index: 0, text: "新しい！" }), null);
  assert.equal(move({ direction: "older", text: "書きかけ" }), null);
  assert.equal(move({ direction: "older", index: 0, text: "新しい", selectionStart: 0, selectionEnd: 3 }), null);
  // 書き換えたあと全部消して空にすれば、いちばん新しい発言からやり直す
  assert.deepEqual(move({ direction: "older", index: 2, text: "" }), { index: 0, text: "新しい", caret: 3 });
});
