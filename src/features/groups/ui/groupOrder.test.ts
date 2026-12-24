import { test } from "vitest";
import assert from "node:assert/strict";
import { groupSortKeys, moveGroup, orderGroupBuckets, parseUngroupedSpot, splitAtUngrouped, spotAt, UNGROUPED_SORT_ID, ungroupedPosition, type SavedUngroupedSpot } from "./groupOrder";
import { moveInList } from "@/foundation/ui/lib/moveInList";

test("ungroupedPosition: 覚えていなければボードは先頭・リストはいちばん下", () => {
  assert.equal(ungroupedPosition(null, [1, 2, 3], false), 0);
  assert.equal(ungroupedPosition(null, [1, 2, 3], true), 3);
});

test("ungroupedPosition: 覚えた位置はボードとリストで同じ", () => {
  for (const list of [false, true]) {
    assert.equal(ungroupedPosition([], [1, 2, 3], list), 0);
    assert.equal(ungroupedPosition([1], [1, 2, 3], list), 1);
    assert.equal(ungroupedPosition("last", [1, 2, 3], list), 3);
    assert.equal(ungroupedPosition("last", [], list), 0);
  }
});

test("ungroupedPosition: 前の形（前にあるグループの数）は、その位置のまま読む。グループの数より後ろならいちばん下", () => {
  assert.equal(ungroupedPosition(1, [1, 2, 3], false), 1);
  assert.equal(ungroupedPosition(5, [1, 2], true), 2);
});

/** グループの並びと、覚えた位置から決まる、画面の並び（「No Chat Group」は UNGROUPED_SORT_ID） */
const shown = (ids: readonly number[], saved: SavedUngroupedSpot) => groupSortKeys(ids, ungroupedPosition(saved, ids, true));

test("覚えた位置: どのグループを消しても、残りのグループと「No Chat Group」の前後は変わらない", () => {
  const ids = [1, 2, 3, 4];
  for (let at = 0; at <= ids.length; at++) {
    const saved = spotAt(ids, at);
    for (const gone of ids)
      assert.deepEqual(
        shown(ids.filter((id) => id !== gone), saved),
        groupSortKeys(ids, at).filter((id) => id !== gone),
        `前に ${at} 個のとき ${gone} を消す`,
      );
  }
});

test("覚えた位置: 作ったグループ（並びの最後に入る）は、「No Chat Group」がいちばん下ならその上、ほかは下に入る", () => {
  assert.deepEqual(shown([1, 2, 9], spotAt([1, 2], 2)), [1, 2, 9, UNGROUPED_SORT_ID]);
  assert.deepEqual(shown([1, 2, 9], spotAt([1, 2], 1)), [1, UNGROUPED_SORT_ID, 2, 9]);
  assert.deepEqual(shown([1, 2, 9], spotAt([1, 2], 0)), [UNGROUPED_SORT_ID, 1, 2, 9]);
});

test("覚えた位置: 先の並べ替えが画面に映る前に「No Chat Group」を動かしても、いちばん上へ飛ばない", () => {
  // 1・No・2・3 で、3 を 1 の前へ運び、それが映る前に No を 2 の後ろへ運んだ（覚えるのは、そのとき見えていた 1・2 の後ろ）
  assert.deepEqual(shown([3, 1, 2], spotAt([1, 2, 3], 2)), [3, 1, UNGROUPED_SORT_ID, 2]);
});

test("spotAt: いちばん下は「いつもいちばん下」。グループがまだなければ、いちばん上", () => {
  assert.equal(spotAt([1, 2], 2), "last");
  assert.deepEqual(spotAt([1, 2], 1), [1]);
  // 前の形で 0（いちばん上）と覚えたプロジェクトに、あとからグループを作っても、上のまま
  assert.deepEqual(shown([1], spotAt([], 0)), [UNGROUPED_SORT_ID, 1]);
});

test("parseUngroupedSpot: ID の並び・いちばん下・前の形の数を読む。ほかは覚えていないとみなす", () => {
  for (const value of [[], [3, 1], "last", 0, 2]) assert.deepEqual(parseUngroupedSpot(value), value);
  for (const value of [-1, 1.5, "first", ["a"], [1, null], { at: 1 }, true]) assert.equal(parseUngroupedSpot(value), undefined);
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
  assert.deepEqual(groupSortKeys([1, 2], -1), [UNGROUPED_SORT_ID, 1, 2]);
  assert.deepEqual(groupSortKeys([], 0), [UNGROUPED_SORT_ID]);
});

test("moveGroup: グループどうしを入れ替えると、「No Chat Group」の位置は変わらない", () => {
  assert.deepEqual(moveGroup([1, 2, 3], 3, 1, 2, "after"), { ids: [2, 1, 3], spot: null });
  assert.deepEqual(moveGroup([1, 2, 3], 0, 3, 1, "before"), { ids: [3, 1, 2], spot: null });
});

test("moveGroup: 「No Chat Group」を動かすと、グループの並びは変わらない", () => {
  assert.deepEqual(moveGroup([1, 2, 3], 3, UNGROUPED_SORT_ID, 1, "before"), { ids: null, spot: [] });
  assert.deepEqual(moveGroup([1, 2, 3], 0, UNGROUPED_SORT_ID, 2, "after"), { ids: null, spot: [1, 2] });
});

test("moveGroup: グループが「No Chat Group」だけをまたいだら、変わるのは「No Chat Group」の位置だけ", () => {
  assert.deepEqual(moveGroup([1, 2], 1, 1, UNGROUPED_SORT_ID, "after"), { ids: null, spot: [] });
  assert.deepEqual(moveGroup([1, 2], 1, 2, UNGROUPED_SORT_ID, "before"), { ids: null, spot: "last" });
});

test("moveGroup: ほかのグループと「No Chat Group」の両方をまたいだら、どちらも変わる", () => {
  assert.deepEqual(moveGroup([1, 2, 3], 1, 1, 3, "after"), { ids: [2, 3, 1], spot: [] });
  assert.deepEqual(moveGroup([1, 2, 3], 2, 3, 1, "before"), { ids: [3, 1, 2], spot: "last" });
});

test("moveGroup: 並びが変わらない所・並びにない ID なら null", () => {
  assert.equal(moveGroup([1, 2], 1, 1, 1, "after"), null);
  assert.equal(moveGroup([1, 2], 1, 1, UNGROUPED_SORT_ID, "before"), null);
  assert.equal(moveGroup([1, 2], 2, 9, 1, "before"), null);
});

test("moveGroup: 保存した並びと位置から決め直しても、落とした所の並びになる（どこからどこへ動かしても）", () => {
  const ids = [1, 2, 3];
  let moved = 0;
  // 並びと合わないもの（3 だけ・3 と 1 など。DB を控えに戻したあと）も入れる
  const spots: SavedUngroupedSpot[] = [[], [1], [3], [1, 2], [3, 1], [2, 3], "last"];
  for (const saved of spots) {
    const at = ungroupedPosition(saved, ids, true);
    const keys = groupSortKeys(ids, at);
    for (const from of keys)
      for (const to of keys)
        for (const side of ["before", "after"] as const) {
          const move = moveGroup(ids, at, from, to, side);
          if (!move) continue;
          moved++;
          assert.deepEqual(shown(move.ids ?? ids, move.spot ?? saved), moveInList(keys, from, to, side), `${JSON.stringify(saved)} のとき ${from} を ${to} の ${side} へ`);
        }
  }
  assert.ok(moved > 50, `動かした組: ${moved}`);
});
