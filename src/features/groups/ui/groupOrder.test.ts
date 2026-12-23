import { test } from "vitest";
import assert from "node:assert/strict";
import { groupSortKeys, moveGroup, orderGroupBuckets, splitAtUngrouped, UNGROUPED_SORT_ID, ungroupedPosition } from "./groupOrder";

test("ungroupedPosition: 覚えていなければボードは先頭・リストはいちばん下", () => {
  assert.equal(ungroupedPosition(-1, 3, false), 0);
  assert.equal(ungroupedPosition(-1, 3, true), 3);
});

test("ungroupedPosition: 覚えた位置はボードとリストで同じ。グループが減ったらいちばん下に寄せる", () => {
  assert.equal(ungroupedPosition(1, 3, false), 1);
  assert.equal(ungroupedPosition(1, 3, true), 1);
  assert.equal(ungroupedPosition(5, 2, false), 2);
  assert.equal(ungroupedPosition(0, 0, true), 0);
});

test("orderGroupBuckets: グループなしを指定の位置に入れ、グループの順は変えない", () => {
  const b = [
    { kind: "group", key: "a" },
    { kind: "group", key: "b" },
    { kind: "ungrouped", key: "none" },
  ];
  const keys = (at: number) => orderGroupBuckets(b, at).map((x) => x.key);
  assert.deepEqual(keys(0), ["none", "a", "b"]);
  assert.deepEqual(keys(1), ["a", "none", "b"]);
  assert.deepEqual(keys(2), ["a", "b", "none"]);
  assert.deepEqual(keys(9), ["a", "b", "none"]);
});

test("orderGroupBuckets: グループがなければグループなしだけ", () => {
  assert.deepEqual(orderGroupBuckets([{ kind: "ungrouped" }], 0), [{ kind: "ungrouped" }]);
});

test("splitAtUngrouped: すべてのグループの並びの中の位置で、出しているグループを前と後ろに分ける", () => {
  const all = [1, 2, 3, 4];
  const ids = (r: { before: number[]; after: number[] }) => [r.before, r.after];
  assert.deepEqual(ids(splitAtUngrouped(all, (g) => g, all, 2)), [[1, 2], [3, 4]]);
  assert.deepEqual(ids(splitAtUngrouped(all, (g) => g, all, 0)), [[], [1, 2, 3, 4]]);
  assert.deepEqual(ids(splitAtUngrouped(all, (g) => g, all, 4)), [[1, 2, 3, 4], []]);
  // 絞り込みで 2 を出していなくても、3 は「No Chat Group」（位置 2）の後ろのまま
  assert.deepEqual(ids(splitAtUngrouped([1, 3], (g) => g, all, 2)), [[1], [3]]);
});

test("groupSortKeys: 「No Chat Group」をその位置に入れる（範囲の外なら端に寄せる）", () => {
  assert.deepEqual(groupSortKeys([1, 2], 0), [UNGROUPED_SORT_ID, 1, 2]);
  assert.deepEqual(groupSortKeys([1, 2], 1), [1, UNGROUPED_SORT_ID, 2]);
  assert.deepEqual(groupSortKeys([1, 2], 9), [1, 2, UNGROUPED_SORT_ID]);
  assert.deepEqual(groupSortKeys([], 0), [UNGROUPED_SORT_ID]);
});

test("moveGroup: グループどうしを入れ替えると、「No Chat Group」の位置は変わらない", () => {
  assert.deepEqual(moveGroup([1, 2, 3], 3, 1, 2, "after"), { ids: [2, 1, 3], ungroupedAt: null });
  assert.deepEqual(moveGroup([1, 2, 3], 0, 3, 1, "before"), { ids: [3, 1, 2], ungroupedAt: null });
});

test("moveGroup: 「No Chat Group」を動かすと、グループの並びは変わらない", () => {
  assert.deepEqual(moveGroup([1, 2, 3], 3, UNGROUPED_SORT_ID, 1, "before"), { ids: null, ungroupedAt: 0 });
  assert.deepEqual(moveGroup([1, 2, 3], 0, UNGROUPED_SORT_ID, 2, "after"), { ids: null, ungroupedAt: 2 });
});

test("moveGroup: グループが「No Chat Group」だけをまたいだら、変わるのは「No Chat Group」の位置だけ", () => {
  assert.deepEqual(moveGroup([1, 2], 1, 1, UNGROUPED_SORT_ID, "after"), { ids: null, ungroupedAt: 0 });
  assert.deepEqual(moveGroup([1, 2], 1, 2, UNGROUPED_SORT_ID, "before"), { ids: null, ungroupedAt: 2 });
});

test("moveGroup: ほかのグループと「No Chat Group」の両方をまたいだら、どちらも変わる", () => {
  assert.deepEqual(moveGroup([1, 2, 3], 1, 1, 3, "after"), { ids: [2, 3, 1], ungroupedAt: 0 });
  assert.deepEqual(moveGroup([1, 2, 3], 2, 3, 1, "before"), { ids: [3, 1, 2], ungroupedAt: 3 });
});

test("moveGroup: 並びが変わらない所・並びにない ID なら null", () => {
  assert.equal(moveGroup([1, 2], 1, 1, 1, "after"), null);
  assert.equal(moveGroup([1, 2], 1, 1, UNGROUPED_SORT_ID, "before"), null);
  assert.equal(moveGroup([1, 2], 2, 9, 1, "before"), null);
});
