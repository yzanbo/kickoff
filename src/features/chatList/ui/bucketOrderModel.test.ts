import assert from "node:assert/strict";
import { test } from "vitest";
import type { Chat } from "@shared/chat/types";
import { makeChat } from "@shared/chat/testing";
import { makeGroup } from "@shared/groups/testing";
import { makeProject } from "@shared/projects/testing";
import { approvalIndex } from "@shared/chat/stateCounts";
import { bucketChats, type BucketHead } from "./buckets";
import { arrangeBuckets, chatListOptions, chatListOrder } from "./bucketOrderModel";

// 並び順は id の順（新しいほど大きい）
const chat = (id: number, patch: Partial<Chat> = {}) => makeChat(id, { active_at: `2026-11-${String(id).padStart(2, "0")}T00:00:00Z`, ...patch });
const ctx = { pending: approvalIndex([]), groupsOf: (id: number) => (id === 1 ? [makeGroup(1, { position: 1 }), makeGroup(2, { position: 2 }), makeGroup(3, { position: 3 })] : []) };
const keys = (list: readonly BucketHead[]) => list.map((b) => b.key);

/** グループ A（1）・B（2）・C（3）と No Chat Group に 1 つずつ（No Chat Group は固定も） */
const chats = [chat(1, { group_id: 1 }), chat(2, { group_id: 2 }), chat(3, { group_id: 3 }), chat(4), chat(5, { pinned: true })];
const byGroup = bucketChats(chats, { ...ctx, ...chatListOptions("group", "recent"), project: 1 });

test("arrangeBuckets: No Chat Group をすべてのグループの並びの中の位置に置く（0 = 先頭・グループの数 = いちばん下）", () => {
  const at = (n: number) => keys(arrangeBuckets(byGroup, { at: n, groupIds: [1, 2, 3] }));
  assert.deepEqual(at(0), ["p1/ungrouped", "p1/g1", "p1/g2", "p1/g3"]);
  assert.deepEqual(at(2), ["p1/g1", "p1/g2", "p1/ungrouped", "p1/g3"]);
  assert.deepEqual(at(3), ["p1/g1", "p1/g2", "p1/g3", "p1/ungrouped"]);
});

test("arrangeBuckets: 位置を渡さない・グループで分けていない・グループがないときは、まとまり分けの並びの配列をそのまま返す", () => {
  // 写す所（useChatOrder）は位置を渡さないので、No Chat Group はいつもグループのいちばん下
  assert.equal(arrangeBuckets(byGroup), byGroup);
  assert.deepEqual(keys(byGroup), ["p1/g1", "p1/g2", "p1/g3", "p1/ungrouped"]);
  const none = bucketChats(chats, { ...ctx, ...chatListOptions("none", "recent"), project: 1 });
  assert.equal(arrangeBuckets(none, { at: 0, groupIds: [1, 2, 3] }), none);
  assert.equal(arrangeBuckets(byGroup, { at: 0, groupIds: [] }), byGroup);
});

test("arrangeBuckets: 絞り込みで前のグループが隠れても No Chat Group は動かない（A・B・C で B のあと、C だけ残ると No Chat Group → C）", () => {
  const shown = bucketChats([chats[2], chats[3]], { ...ctx, ...chatListOptions("group", "recent"), project: 1 });
  assert.deepEqual(keys(arrangeBuckets(shown, { at: 2, groupIds: [1, 2, 3] })), ["p1/ungrouped", "p1/g3"]);
  // A だけ残ると A → No Chat Group
  const onlyA = bucketChats([chats[0], chats[3]], { ...ctx, ...chatListOptions("group", "recent"), project: 1 });
  assert.deepEqual(keys(arrangeBuckets(onlyA, { at: 2, groupIds: [1, 2, 3] })), ["p1/g1", "p1/ungrouped"]);
});

test("arrangeBuckets: 固定はいちばん上、アーカイブ済みはいちばん下のまま", () => {
  const head = (key: string, kind: BucketHead["kind"], group?: number): BucketHead => ({ key, kind, label: key, ...(group === undefined ? {} : { group: makeGroup(group) }) });
  const list = [head("pinned", "pinned"), head("g1", "group", 1), head("g2", "group", 2), head("ungrouped", "ungrouped"), head("archived", "archived")];
  assert.deepEqual(keys(arrangeBuckets(list, { at: 1, groupIds: [1, 2] })), ["pinned", "g1", "ungrouped", "g2", "archived"]);
});

test("chatListOrder: 平らな並び（まとまりの順・中の階層の順・アーカイブ済みはそのまとまりの後ろ）と並べ替えの範囲", () => {
  const withArchived = [...chats, chat(6, { group_id: 1, archived_at: "2026-11-30T00:00:00Z" })];
  const order = chatListOrder(bucketChats(withArchived, { ...ctx, ...chatListOptions("group", "status"), project: 1 }), false);
  assert.deepEqual(order.ids, [1, 6, 2, 3, 5, 4]);
  assert.deepEqual([order.index.get(1), order.index.get(4)], [0, 5]);
  assert.deepEqual([order.scope.get(1), order.scope.get(6), order.scope.get(5), order.scope.get(4)], ["p1/g1", "p1/g1/archived", "p1/ungrouped/pinned", "p1/ungrouped"]);
});

test("chatListOrder: 全プロジェクトで分けたときは、プロジェクトの中のまとまりを範囲にする（中の階層がなければプロジェクト）", () => {
  const projects = [makeProject(1), makeProject(2)];
  const all = [...chats, chat(7, { project_id: 2 })];
  const grouped = chatListOrder(bucketChats(all, { ...ctx, projects, ...chatListOptions("group", "recent"), by: ["project", "group"] }), true);
  assert.deepEqual([grouped.scope.get(1), grouped.scope.get(4), grouped.scope.get(7)], ["p1/g1", "p1/ungrouped", "p2/ungrouped"]);
  const flat = chatListOrder(bucketChats(all, { ...ctx, projects, ...chatListOptions("none", "recent"), by: ["project"] }), true);
  assert.deepEqual([flat.scope.get(1), flat.scope.get(7)], ["p1", "p2"]);
});
