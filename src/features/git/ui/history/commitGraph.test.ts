import assert from "node:assert/strict";
import { test } from "vitest";
import { layoutGraph, linearChain, rowLanes } from "./commitGraph";

test("一本道の履歴は、すべて 1 列目に並ぶ", () => {
  const { rows, lanes } = layoutGraph([
    { hash: "c", parents: ["b"] },
    { hash: "b", parents: ["a"] },
    { hash: "a", parents: [] },
  ]);
  assert.equal(lanes, 1);
  assert.deepEqual(rows.map((r) => r.col), [0, 0, 0]);
  assert.deepEqual(rows[2].bottom, []);
  // いちばん新しいコミット（ブランチの先頭）の上には線を引かない
  assert.deepEqual(rows[0].top, []);
  assert.deepEqual(rows[1].top.map((e) => [e.from, e.to]), [[0, 0]]);
});

test("枝分かれとマージ: マージの点から 2 本に分かれ、分かれたところで 1 本に戻る", () => {
  // m = マージ（親 b と x）、x は a から分かれたブランチ
  const { rows, lanes } = layoutGraph([
    { hash: "m", parents: ["b", "x"] },
    { hash: "x", parents: ["a"] },
    { hash: "b", parents: ["a"] },
    { hash: "a", parents: [] },
  ]);
  assert.equal(lanes, 2);
  assert.deepEqual(rows.map((r) => r.col), [0, 1, 0, 0]);
  // マージの点から、1 列目（b）と 2 列目（x）へ伸びる
  assert.deepEqual(rows[0].bottom.map((e) => [e.from, e.to]), [[0, 0], [0, 1]]);
  // x の親 a は 2 列目で待つ。b も a を待つので、b の行で 2 列目を 1 列目（本流）に合流させる
  assert.deepEqual(rows[2].bottom.map((e) => [e.from, e.to]), [[0, 0], [1, 0]]);
  assert.deepEqual(rows[3].top.map((e) => [e.from, e.to]), [[0, 0]]);
});

test("右の列のブランチが、左の列の待っている親へ合流する行でも、左の列の線は途切れない", () => {
  // h（1 列目）の親は a。f2 → f1 は h より前に分かれていない別のブランチで、f1 の親も a
  const { rows } = layoutGraph([
    { hash: "h", parents: ["a"] },
    { hash: "f2", parents: ["f1"] },
    { hash: "f1", parents: ["a"] },
    { hash: "a", parents: [] },
  ]);
  assert.deepEqual(rows.map((r) => r.col), [0, 1, 1, 0]);
  // f1 の行の下半分: 1 列目の線はそのまま下へ、2 列目から 1 列目へ曲がって合流する
  assert.deepEqual(
    rows[2].bottom.map((e) => [e.from, e.to]).sort(),
    [[0, 0], [1, 0]],
  );
});

test("行の列の数は、その行の点と線が通るいちばん右の列まで（ほかの行の広さに引きずられない）", () => {
  // m = マージ（親 b と x）。x の枝が閉じたあとの行は 1 列だけ
  const { rows, lanes } = layoutGraph([
    { hash: "m", parents: ["b", "x"] },
    { hash: "x", parents: ["a"] },
    { hash: "b", parents: ["a"] },
    { hash: "a", parents: ["z"] },
    { hash: "z", parents: [] },
  ]);
  assert.equal(lanes, 2);
  assert.deepEqual(rows.map(rowLanes), [2, 2, 2, 1, 1]);
});

test("ファイルの履歴は表の並びのまま 1 本の線（本当の親は見ない）。続きがあれば、いちばん下から線を下へ伸ばす", () => {
  const commits = [{ hash: "c" }, { hash: "b" }, { hash: "a" }];
  assert.deepEqual(linearChain(commits, false), [
    { hash: "c", parents: ["b"] },
    { hash: "b", parents: ["a"] },
    { hash: "a", parents: [] },
  ]);
  const { rows, lanes } = layoutGraph(linearChain(commits, true));
  assert.equal(lanes, 1);
  assert.deepEqual(rows.map((r) => r.col), [0, 0, 0]);
  assert.deepEqual(rows[2].bottom.map((e) => [e.from, e.to]), [[0, 0]]);
  assert.deepEqual(linearChain([], true), []);
});
