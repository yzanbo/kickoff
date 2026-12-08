import { test } from "vitest";
import assert from "node:assert/strict";
import { makeChat } from "@shared/chat/testing";
import { approvalIndex, chatStateOf } from "@shared/chat/stateCounts";
import type { Chat } from "@shared/chat/types";
import { bulkSeenLabel, bulkSeenNote, planBulkSeen } from "./bulkSeenModel";

const ARCHIVED_AT = "2026-12-01T00:00:00.000Z";

/** 一覧から親ごとの子を引く表と、回答待ちを見た状態の決め方 */
function setup(chats: readonly Chat[], pendingIds: readonly number[] = []) {
  const children = new Map<number, Chat[]>();
  for (const c of chats) if (c.parent_chat_id !== null) children.set(c.parent_chat_id, [...(children.get(c.parent_chat_id) ?? []), c]);
  const pending = approvalIndex(pendingIds.map((chat_id) => ({ chat_id })));
  return { childrenOf: (id: number) => children.get(id), stateOf: (c: Chat) => chatStateOf(c, pending) };
}

const ids = (chats: readonly Chat[]) => chats.map((c) => c.id).sort((a, b) => a - b);

test("未読の印があるものだけを変え、子と孫も入れる", () => {
  const chats = [makeChat(1, { unread: true }), makeChat(2), makeChat(3, { parent_chat_id: 2, unread: true }), makeChat(4, { parent_chat_id: 3, unread: true })];
  const { childrenOf, stateOf } = setup(chats);
  const plan = planBulkSeen([chats[0], chats[1]], childrenOf, stateOf);
  assert.deepEqual(ids(plan.targets), [1, 3, 4]);
  assert.equal(bulkSeenLabel(plan), "3 件を既読にする");
  assert.equal(bulkSeenNote(plan), null);
});

test("作業中・回答待ちは未読の印があっても変えない", () => {
  const chats = [makeChat(1, { unread: true, status: "running" }), makeChat(2, { unread: true }), makeChat(3, { unread: true })];
  const { childrenOf, stateOf } = setup(chats, [2]);
  assert.deepEqual(ids(planBulkSeen(chats, childrenOf, stateOf).targets), [3]);
});

test("失敗は未読の印だけを消す対象に入れ、残る失敗として数える（読んだあとの失敗も数える。確認した失敗は数えない）", () => {
  const chats = [
    makeChat(1, { unread: true, status: "failed", failure_handling: null }),
    makeChat(2, { unread: false, status: "failed", failure_handling: null }),
    makeChat(3, { unread: true, status: "failed", failure_handling: "acknowledged" }),
  ];
  const { childrenOf, stateOf } = setup(chats);
  const plan = planBulkSeen(chats, childrenOf, stateOf);
  assert.deepEqual(ids(plan.targets), [1, 3]);
  assert.equal(plan.failuresLeft, 2);
  assert.equal(bulkSeenNote(plan), "失敗 2 件は残ります");
});

test("変わるものがなければ 0 件", () => {
  const chats = [makeChat(1), makeChat(2, { status: "failed", failure_handling: null })];
  const { childrenOf, stateOf } = setup(chats);
  const plan = planBulkSeen(chats, childrenOf, stateOf);
  assert.equal(bulkSeenLabel(plan), "0 件を既読にする");
  assert.equal(bulkSeenNote(plan), "失敗 1 件は残ります");
});

test("アーカイブ済みの子孫は、親もアーカイブ済みのとき・withArchived のときだけ入れる", () => {
  const chats = [
    makeChat(1),
    makeChat(2, { parent_chat_id: 1, unread: true, archived_at: ARCHIVED_AT }),
    makeChat(3, { archived_at: ARCHIVED_AT }),
    makeChat(4, { parent_chat_id: 3, unread: true, archived_at: ARCHIVED_AT }),
  ];
  const { childrenOf, stateOf } = setup(chats);
  assert.deepEqual(ids(planBulkSeen([chats[0], chats[2]], childrenOf, stateOf).targets), [4]);
  assert.deepEqual(ids(planBulkSeen([chats[0], chats[2]], childrenOf, stateOf, { withArchived: true }).targets), [2, 4]);
});

test("子が親と同じまとまりに並んでいても 1 回だけ数え、親を巡る壊れたデータでも止まる", () => {
  const chats = [makeChat(1, { unread: true, parent_chat_id: 2 }), makeChat(2, { unread: true, parent_chat_id: 1 })];
  const { childrenOf, stateOf } = setup(chats);
  assert.deepEqual(ids(planBulkSeen([chats[0], chats[1], chats[0]], childrenOf, stateOf).targets), [1, 2]);
});
