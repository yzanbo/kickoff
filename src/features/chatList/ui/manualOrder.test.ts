import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { makeGroup } from "@shared/groups/testing";
import { bucketChats } from "./buckets";
import { bucketScopes, byManual, canMoveTogether, draftAnchor, insertNear, mixesPinned } from "./manualOrder";
import { approvalIndex } from "@shared/chat/stateCounts";

test("byManual: まだ並べていない新しいチャットがいちばん上（新しい順）、そのあと position の順", () => {
  const chats = [makeChat(1, { position: 1 }), makeChat(2, { position: 0 }), makeChat(3), makeChat(4), makeChat(5, { position: 2 })];
  assert.deepEqual([...chats].sort(byManual).map((c) => c.id), [4, 3, 2, 1, 5]);
});

test("bucketScopes: いちばん外のまとまりのキー（中の階層も同じ）。まとまりのアーカイブ済みはそのキー", () => {
  const groups = [makeGroup(4, { position: 1 })];
  const chats = [makeChat(1, { group_id: 4, status: "running" }), makeChat(2, { group_id: 4 }), makeChat(3, { group_id: 4, archived_at: "x" }), makeChat(5, { pinned: true }), makeChat(6)];
  const buckets = bucketChats(chats, { pending: approvalIndex([]), groupsOf: () => groups, by: ["group", "status"], project: 1, pinned: true, archived: "perBucket" });
  const scopes = bucketScopes(buckets);
  assert.equal(scopes.get(1), "p1/g4");
  assert.equal(scopes.get(2), "p1/g4");
  assert.equal(scopes.get(3), "p1/g4/archived");
  assert.equal(scopes.get(5), "p1/pinned");
  assert.equal(scopes.get(6), "p1/ungrouped");
});

test("bucketScopes: 所属先の中でも固定と通常は別の範囲（状態順・最近順で共通）", () => {
  const chats = [makeChat(1, { group_id: 4, pinned: true }), makeChat(2, { group_id: 4, status: "running" }), makeChat(3, { group_id: 4 }), makeChat(4, { group_id: 4, pinned: true, archived_at: "x" }), makeChat(5, { pinned: true })];
  for (const by of [["group"], ["group", "status"]] as const) {
    const list = bucketChats(chats, { pending: approvalIndex([]), groupsOf: () => [makeGroup(4)], by, project: 1, pinned: "nested", archived: "perBucket" });
    const scopes = bucketScopes(list);
    assert.equal(scopes.get(1), "p1/g4/pinned");
    assert.equal(scopes.get(2), "p1/g4");
    assert.equal(scopes.get(3), "p1/g4");
    assert.equal(scopes.get(4), "p1/g4/archived");
    assert.equal(scopes.get(5), "p1/ungrouped/pinned");
  }
});

test("draftAnchor: タブの列で下書きより前に見える、同じまとまりのチャットのいちばん後ろ。なければ null", () => {
  // サイドバーの並び 3 → 1 → 2。ペインは [c1, c2, 新, c3] → 並べ替えると [c3, c1, 新, c2]
  const order = new Map([
    [3, 0],
    [1, 1],
    [2, 2],
  ]);
  const spot = { chatIds: [1, 2, 3], before: 2 };
  assert.equal(draftAnchor(spot, order, () => true), 1);
  // 同じまとまりのチャットだけを見る
  assert.equal(draftAnchor(spot, order, (id) => id !== 1), 3);
  assert.equal(draftAnchor(spot, order, (id) => id === 2), null);
  // いちばん前のタブなら null
  assert.equal(draftAnchor({ chatIds: [1, 2], before: 0 }, order, () => true), null);
  // サイドバーの並びにないチャットは後ろ
  assert.equal(draftAnchor({ chatIds: [9, 2], before: 1 }, order, () => true), 2);
});

test("insertNear: 前後へ入れ、もとの位置にあれば動かす。target がなければ null", () => {
  assert.deepEqual(insertNear([1, 6, 7], 3, 6, "before"), [1, 3, 6, 7]);
  assert.deepEqual(insertNear([1, 6, 7], 3, 7, "after"), [1, 6, 7, 3]);
  assert.deepEqual(insertNear([3, 1, 6], 3, 6, "after"), [1, 6, 3]);
  assert.equal(insertNear([1, 6], 3, 9, "after"), null);
});

test("insertNear: 複数なら、渡した順のまま続けて入れる（target が入れるものの中なら null）", () => {
  assert.deepEqual(insertNear([1, 6, 7], [5, 3], 6, "before"), [1, 5, 3, 6, 7]);
  assert.deepEqual(insertNear([1, 6, 7], [5, 3], 7, "after"), [1, 6, 7, 5, 3]);
  assert.deepEqual(insertNear([3, 1, 6], [5, 3], 6, "after"), [1, 6, 5, 3]);
  assert.equal(insertNear([1, 6], [3, 6], 6, "after"), null);
});

test("canMoveTogether: 選んだものが全部、落とす先の行と同じ範囲のときだけ並べ替える（落とす先が動かすものの中・ほかの範囲が混ざれば false）", () => {
  const scope = new Map([
    [1, "p1/g4"],
    [2, "p1/g4"],
    [3, "p1/g4"],
    [4, "p1/ungrouped"],
    [5, "p1/g4/archived"],
  ]);
  assert.equal(canMoveTogether(scope, [1, 2], 3), true);
  assert.equal(canMoveTogether(scope, [1, 2], 2), false);
  assert.equal(canMoveTogether(scope, [1, 4], 3), false);
  assert.equal(canMoveTogether(scope, [1, 5], 3), false);
  // 範囲にないもの（子チャット）が混ざる・落とす先が範囲にない
  assert.equal(canMoveTogether(scope, [1, 9], 3), false);
  assert.equal(canMoveTogether(scope, [1], 9), false);
  assert.equal(canMoveTogether(scope, [], 3), false);
});

test("mixesPinned: 同じまとまりのものだけで、固定したものとしていないものが混ざっているか（ほかのまとまりのものが混ざる・どれも行と違う範囲のものだけなら false）", () => {
  const groups = [makeGroup(4)];
  const chats = [makeChat(1, { group_id: 4 }), makeChat(2, { group_id: 4 }), makeChat(3, { group_id: 4, pinned: true }), makeChat(4, { group_id: 4, pinned: true }), makeChat(5, { group_id: 4, archived_at: "x" }), makeChat(6)];
  const scope = bucketScopes(bucketChats(chats, { pending: approvalIndex([]), groupsOf: () => groups, by: ["group"], project: 1, pinned: "nested", archived: "perBucket" }));
  assert.equal(mixesPinned(scope, [1, 3], 2), true);
  assert.equal(mixesPinned(scope, [1, 3], 4), true);
  for (const [moved, target] of [[[1], 2], [[3], 2], [[3, 4], 2], [[1, 3, 6], 2], [[1, 3, 5], 2], [[1, 9], 2], [[1, 3], 1], [[1, 3], 9]] as const)
    assert.equal(mixesPinned(scope, moved, target), false, `${moved} → ${target}`);
  // まとめないとき（固定は「固定」のまとまりに出る）も同じ
  const flat = bucketScopes(bucketChats(chats, { pending: approvalIndex([]), by: [], project: 1, pinned: true, archived: "tail" }));
  assert.equal(mixesPinned(flat, [1, 3], 2), true);
  assert.equal(mixesPinned(flat, [1, 3], 4), true);
  for (const [moved, target] of [[[1], 2], [[3], 2], [[3, 4], 2], [[1, 3, 5], 2]] as const) assert.equal(mixesPinned(flat, moved, target), false, `まとめない: ${moved} → ${target}`);
});
