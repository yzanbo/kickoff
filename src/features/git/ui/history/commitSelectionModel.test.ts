import assert from "node:assert/strict";
import { test } from "vitest";
import { applyOrder, clickSelection, commitListText, inTableOrder, isMultiTarget, joinPatches, singleSelection } from "./commitSelectionModel";

const order = ["e", "d", "c", "b", "a"];
const plain = { meta: false, shift: false };
const meta = { meta: true, shift: false };
const shift = { meta: false, shift: true };

test("clickSelection: ふつうのクリックは 1 つだけ。⌘ は足す・外す（主のコミットは最後にクリックした行、外したら残りの最後）", () => {
  assert.deepEqual(clickSelection(null, "c", order, meta), singleSelection("c"));
  const two = clickSelection(singleSelection("c"), "a", order, meta);
  assert.deepEqual(two, { hashes: ["c", "a"], anchor: "a", primary: "a" });
  assert.deepEqual(clickSelection(two, "d", order, plain), singleSelection("d"));
  // 主のコミットを外すと残りの最後、主でないものを外すと主はそのまま
  assert.deepEqual(clickSelection(two, "a", order, meta), { hashes: ["c"], anchor: "a", primary: "c" });
  assert.deepEqual(clickSelection(two, "c", order, meta), { hashes: ["a"], anchor: "c", primary: "a" });
  // 最後の 1 つを外すと何も選ばない
  assert.equal(clickSelection(singleSelection("c"), "c", order, meta), null);
});

test("clickSelection: Shift は起点から押した行までを足す（上へも下へも。起点が表にないならふつうのクリック）", () => {
  assert.deepEqual(clickSelection(singleSelection("d"), "b", order, shift), { hashes: ["d", "c", "b"], anchor: "d", primary: "b" });
  assert.deepEqual(clickSelection(singleSelection("b"), "d", order, shift), { hashes: ["b", "c", "d"], anchor: "b", primary: "d" });
  // ⌘ で選んだものは残し、範囲と重なる分は並べ直す
  const picked = { hashes: ["a", "d"], anchor: "d", primary: "d" };
  assert.deepEqual(clickSelection(picked, "c", order, shift), { hashes: ["a", "d", "c"], anchor: "d", primary: "c" });
  assert.deepEqual(clickSelection(singleSelection("x"), "c", order, shift), singleSelection("c"));
});

test("isMultiTarget: いくつか選んでいて、そのうちの行を右クリックしたときだけ", () => {
  const two = { hashes: ["c", "a"], anchor: "a", primary: "a" };
  assert.equal(isMultiTarget(two, "c"), true);
  assert.equal(isMultiTarget(two, "b"), false);
  assert.equal(isMultiTarget(singleSelection("c"), "c"), false);
  assert.equal(isMultiTarget(null, "c"), false);
});

test("当てる順: 表の並び（新しい順）にし、チェリーピックは古い順・リバートは新しい順。表にないものは外す", () => {
  const commits = order.map((hash) => ({ hash }));
  const chosen = inTableOrder(["a", "x", "d", "b"], commits);
  assert.deepEqual(chosen.map((c) => c.hash), ["d", "b", "a"]);
  assert.deepEqual(applyOrder("cherry_pick", chosen).map((c) => c.hash), ["a", "b", "d"]);
  assert.deepEqual(applyOrder("revert", chosen).map((c) => c.hash), ["d", "b", "a"]);
});

test("commitListText: 短い番号と件名を 1 行ずつ、多ければ残りの数", () => {
  const commits = ["1111111aaa", "2222222bbb", "3333333ccc"].map((hash, i) => ({ hash, subject: `件名 ${i}` }));
  assert.equal(commitListText(commits), "・1111111 件名 0\n・2222222 件名 1\n・3333333 件名 2");
  assert.equal(commitListText(commits, 3, 2), "・1111111 件名 0\n・2222222 件名 1\nほか 1 件");
  // 全部の数が並べた分より多ければ（コアが件名を 10 件までしか返さないとき）、残りを数で
  assert.equal(commitListText(commits.slice(0, 1), 3), "・1111111 件名 0\nほか 2 件");
});

test("joinPatches: 空行で区切ってつなげ、全体が上限を超えたら null", () => {
  assert.equal(joinPatches(["From a\nx\n\n", "From b\ny"], 100), "From a\nx\n\nFrom b\ny\n");
  assert.equal(joinPatches(["12345", "67890"], 13), "12345\n\n67890\n");
  assert.equal(joinPatches(["12345", "67890"], 12), null);
});
