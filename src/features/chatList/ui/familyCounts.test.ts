import { test } from "vitest";
import assert from "node:assert/strict";
import { makeChat } from "@shared/chat/testing";
import { approvalIndex, cornerCounts } from "@shared/chat/stateCounts";
import { familyCounts, familyIndex, withCountedDescendants } from "./familyCounts";

const none = approvalIndex([]);

test("親のチャットに、子と孫の状態も足して数える", () => {
  const parent = makeChat(1);
  const child = makeChat(2, { parent_chat_id: 1, status: "running" });
  const grandchild = makeChat(3, { parent_chat_id: 2, unread: true });
  const index = familyIndex([parent, child, grandchild]);
  assert.deepEqual(familyCounts([parent], index, none), { running: 1, needs_input: 0, unread: 1, failed: 0 });
});

test("回答待ちの依頼がある子チャットは回答待ちに数える", () => {
  const parent = makeChat(1, { unread: true });
  const child = makeChat(2, { parent_chat_id: 1, status: "running" });
  const index = familyIndex([parent, child]);
  assert.deepEqual(familyCounts([parent], index, approvalIndex([{ chat_id: 2 }])), { running: 0, needs_input: 1, unread: 1, failed: 0 });
});

test("子チャットが親と同じまとまりに並んでいても 1 回だけ数える", () => {
  const parent = makeChat(1, { unread: true });
  const child = makeChat(2, { parent_chat_id: 1, unread: true });
  const index = familyIndex([parent, child]);
  assert.deepEqual(familyCounts([parent, child], index, none), { running: 0, needs_input: 0, unread: 2, failed: 0 });
});

test("一覧にないチャット（アーカイブ済み）と、その子は数えない", () => {
  const archived = makeChat(1, { unread: true, archived_at: "2026-01-01T00:00:00.000Z" });
  const child = makeChat(2, { parent_chat_id: 1, unread: true });
  // 数える一覧はアーカイブしていないものだけ。親がないので、子は自分だけの家族になる
  const index = familyIndex([child]);
  assert.deepEqual(familyCounts([archived], index, none), { running: 0, needs_input: 0, unread: 0, failed: 0 });
});

test("ほかのまとまりのチャットの子は数えない", () => {
  const a = makeChat(1);
  const b = makeChat(2);
  const childOfB = makeChat(3, { parent_chat_id: 2, status: "running" });
  const index = familyIndex([a, b, childOfB]);
  assert.deepEqual(familyCounts([a], index, none), { running: 0, needs_input: 0, unread: 0, failed: 0 });
});

test("withCountedDescendants: まとまりのチップの角の数に、作業中・回答待ち・未読の子と孫も入る", () => {
  const parent = makeChat(1);
  const running = makeChat(2, { parent_chat_id: 1, status: "running" });
  const waiting = makeChat(3, { parent_chat_id: 1, status: "running" });
  const grandchild = makeChat(4, { parent_chat_id: 2, unread: true });
  const pending = approvalIndex([{ chat_id: 3 }]);
  const listed = withCountedDescendants([parent], familyIndex([parent, running, waiting, grandchild]), pending);
  assert.deepEqual(cornerCounts(listed, pending), { running: 1, needs_input: 1, unread: 1 });
  assert.deepEqual(listed.map((c) => c.id).sort(), [1, 2, 3, 4], "数えた子は、チップを押すと出る一覧にも並ぶ");
});

test("withCountedDescendants: 渡したチャットは既読・アーカイブ済みも残し、既読の子は足さない。同じまとまりに並ぶ子は 1 回だけ", () => {
  const parent = makeChat(1);
  const readChild = makeChat(2, { parent_chat_id: 1 });
  const listedChild = makeChat(3, { parent_chat_id: 1, unread: true });
  const archived = makeChat(4, { unread: true, archived_at: "2026-01-01T00:00:00.000Z" });
  const listed = withCountedDescendants([parent, listedChild, archived], familyIndex([parent, readChild, listedChild]), none);
  assert.deepEqual(
    listed.map((c) => c.id),
    [1, 3, 4],
  );
});

test("親を巡る壊れたデータでも止まる", () => {
  const a = makeChat(1, { parent_chat_id: 2, unread: true });
  const b = makeChat(2, { parent_chat_id: 1 });
  const index = familyIndex([a, b]);
  assert.deepEqual(familyCounts([a], index, none), { running: 0, needs_input: 0, unread: 1, failed: 0 });
});
