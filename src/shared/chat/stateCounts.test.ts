import assert from "node:assert/strict";
import { test } from "vitest";
import type { Chat } from "@shared/chat/types";
import { makeChat } from "@shared/chat/testing";
import { approvalIndex, chatStateOf, cornerColumnOf, cornerCounts, COUNTED_COLUMNS, CORNER_COLUMNS, countedColumnOf, stateCounts } from "./stateCounts";

const chat = (id: number, status: Chat["status"], unread = false) => makeChat(id, { status, unread });

test("approvalIndex: 回答待ちの依頼があるチャットの ID の集まり（同じチャットの依頼が複数あっても 1 つ）", () => {
  const index = approvalIndex([{ chat_id: 1 }, { chat_id: 3 }, { chat_id: 1 }]);
  assert.deepEqual([...index].sort(), [1, 3]);
  assert.equal(approvalIndex([]).size, 0);
});

test("chatStateOf: 回答待ちの依頼があれば、作業中でも回答待ち", () => {
  const index = approvalIndex([{ chat_id: 1 }]);
  assert.equal(chatStateOf(chat(1, "running"), index), "needs_input");
  assert.equal(chatStateOf(chat(2, "running"), index), "running");
});

test("chatStateOf: 依頼がなければ、チャットの状態どおり（失敗・未読・既読）", () => {
  const none = approvalIndex([]);
  // 失敗は読んだあとも手当てするまで失敗、確認したら既読
  assert.equal(chatStateOf(chat(1, "failed", true), none), "failed");
  assert.equal(chatStateOf(chat(1, "failed"), none), "failed");
  assert.equal(chatStateOf(makeChat(1, { status: "failed", failure_handling: "acknowledged" }), none), "read");
  assert.equal(chatStateOf(chat(1, "completed", true), none), "unread");
  assert.equal(chatStateOf(chat(1, "completed"), none), "read");
});

test("countedColumnOf: 数える状態（失敗は読んだあとも手当てするまで失敗）。既読とアーカイブ済みは null", () => {
  const pending = approvalIndex([{ chat_id: 2 }]);
  assert.equal(countedColumnOf(chat(1, "running"), pending), "running");
  assert.equal(countedColumnOf(chat(2, "running"), pending), "needs_input");
  assert.equal(countedColumnOf(chat(3, "failed", true), pending), "failed");
  assert.equal(countedColumnOf(chat(3, "failed"), pending), "failed");
  assert.equal(countedColumnOf(chat(4, "completed"), pending), null);
  assert.equal(countedColumnOf({ ...chat(5, "running"), archived_at: "2026-01-01T00:00:00Z" }, pending), null);
});

test("stateCounts: 作業中・回答待ち・未読・失敗の数（カンバンの列と同じ決め方。既読とアーカイブ済みは数えない）", () => {
  const list = [
    chat(1, "running"),
    chat(2, "running"),
    // 回答待ちの依頼がある（approvals から引く）
    chat(3, "running"),
    chat(4, "completed", true),
    chat(5, "failed", true),
    // 読んだあとに残った失敗も失敗に数える
    chat(10, "failed"),
    chat(6, "completed"),
    // 確認した失敗は既読なので数えない
    makeChat(9, { status: "failed", failure_handling: "acknowledged" }),
    // 回答待ちの依頼がある（approvals から引く）
    chat(7, "running"),
  ];
  const archived = { ...chat(8, "running"), archived_at: "2026-01-01T00:00:00Z" };
  assert.deepEqual(stateCounts([...list, archived], approvalIndex([{ chat_id: 3 }, { chat_id: 7 }, { chat_id: 8 }])), { running: 2, needs_input: 2, unread: 1, failed: 2 });
  assert.deepEqual(stateCounts([], approvalIndex([])), { running: 0, needs_input: 0, unread: 0, failed: 0 });
});

test("stateCounts: 依頼と状態がずれた一瞬（依頼が残ったまま止まった・依頼が消えて状態が戻る前）も、0 未満や二重には数えない", () => {
  // 「作業中 = 動いている数 − 回答待ちの数」の引き算で数えると、ここが -1 になる
  assert.deepEqual(stateCounts([chat(1, "completed")], approvalIndex([{ chat_id: 1 }])), { running: 0, needs_input: 1, unread: 0, failed: 0 });
});

test("数える状態と隅の状態は、全体の並びの順（作業中 → 回答待ち → 未読 → 失敗 / 隅は失敗なし）", () => {
  assert.deepEqual([...COUNTED_COLUMNS], ["running", "needs_input", "unread", "failed"]);
  assert.deepEqual([...CORNER_COLUMNS], ["running", "needs_input", "unread"]);
});

test("cornerColumnOf: まだ読んでいない失敗は未読の隅、読んだあとに残った失敗は隅に出さない（状態の数とはここだけ違う）", () => {
  const pending = approvalIndex([{ chat_id: 2 }]);
  assert.equal(cornerColumnOf(chat(1, "running"), pending), "running");
  assert.equal(cornerColumnOf(chat(2, "failed"), pending), "needs_input");
  assert.equal(cornerColumnOf(chat(3, "failed", true), pending), "unread");
  assert.equal(cornerColumnOf(chat(4, "failed"), pending), null);
  assert.equal(cornerColumnOf(chat(5, "completed", true), pending), "unread");
  assert.equal(cornerColumnOf(chat(6, "completed"), pending), null);
  // 確認した失敗を未読にしたら、ふつうの未読
  assert.equal(cornerColumnOf(makeChat(7, { status: "failed", unread: true, failure_handling: "acknowledged" }), pending), "unread");
  assert.equal(cornerColumnOf({ ...chat(8, "failed", true), archived_at: "2026-01-01T00:00:00Z" }, pending), null);
});

test("cornerCounts: 隅の 3 つ（作業中・回答待ち・未読）を数え、読んだ失敗は数えない", () => {
  const list = [chat(1, "running"), chat(2, "running"), chat(3, "failed", true), chat(4, "failed"), chat(5, "completed", true)];
  assert.deepEqual(cornerCounts(list, approvalIndex([{ chat_id: 2 }])), { running: 1, needs_input: 1, unread: 2 });
  assert.deepEqual(stateCounts(list, approvalIndex([{ chat_id: 2 }])), { running: 1, needs_input: 1, unread: 1, failed: 2 });
});
