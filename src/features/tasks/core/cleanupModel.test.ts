import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskState } from "@shared/chat/chatTask";
import type { TaskLock } from "@shared/tasks/lock";
import { cleanupBackOf, cleanupMarkOnMove, cleanupNoticeOf, NO_CLEANUP_MARK } from "./cleanupModel";

const NOW = "2026-12-01T00:00:00.000Z";

test("印: AI が完了・取消へ入ったらその時刻とチャットで出し、ほかの移し（人が完了・取消にしたときも）では消す", () => {
  assert.deepEqual(cleanupMarkOnMove("done", { actor: "ai", chatId: 7, now: NOW }), { cleanup_notice_at: NOW, cleanup_notice_chat_id: 7 });
  assert.deepEqual(cleanupMarkOnMove("cancelled", { actor: "ai", chatId: 7, now: NOW }), { cleanup_notice_at: NOW, cleanup_notice_chat_id: 7 });
  // チャットの分からない AI の移しでも出す（戻す先のロックは見ずに、いつでも戻せる）
  assert.deepEqual(cleanupMarkOnMove("done", { actor: "ai", now: NOW }), { cleanup_notice_at: NOW, cleanup_notice_chat_id: null });
  for (const [to, actor] of [
    ["done", "user"],
    ["cancelled", "user"],
    ["implementing", "ai"],
    ["impl_review_waiting", "user"],
  ] as const) {
    assert.deepEqual(cleanupMarkOnMove(to, { actor, chatId: 7, now: NOW }), NO_CLEANUP_MARK, `${to} ${actor}`);
  }
});

test("戻す先: 印のある完了・取消で、最後の行がいまの状態へ移した行ならその from。印がない・ほかの状態なら履歴を読まずに null、履歴が食い違っても null", () => {
  const shown = { state: "done", cleanup_notice_at: NOW } as const;
  assert.equal(cleanupBackOf(shown, () => ({ from: "implementing", to: "done" })), "implementing");
  assert.equal(cleanupBackOf({ state: "cancelled", cleanup_notice_at: NOW }, () => ({ from: "spec_writing", to: "cancelled" })), "spec_writing");
  assert.equal(cleanupBackOf(shown, () => ({ from: "done", to: "implementing" })), null);
  assert.equal(cleanupBackOf(shown, () => undefined), null);

  let reads = 0;
  const last = () => {
    reads += 1;
    return { from: "implementing", to: "done" } as const;
  };
  assert.equal(cleanupBackOf({ state: "done", cleanup_notice_at: null }, last), null);
  assert.equal(cleanupBackOf({ state: "implementing", cleanup_notice_at: NOW }, last), null);
  assert.equal(reads, 0);
});

test("要約の形: 出ているときだけ、戻す先でのロックとつないだチャットの作業中を求める", () => {
  const lock: TaskLock = { kind: "busy", chat_id: 3, chat_name: "実装", has_queue: false };
  const asked: string[] = [];
  const parts = {
    last: () => ({ from: "impl_review_waiting", to: "done" }) as const,
    lockOn: (back: TaskState) => {
      asked.push(`lock ${back}`);
      return lock;
    },
    chatsWorking: () => {
      asked.push("chats");
      return true;
    },
  };
  assert.deepEqual(cleanupNoticeOf({ state: "done", cleanup_notice_at: NOW }, parts), { back: "impl_review_waiting", back_lock: lock, chats_working: true });
  assert.deepEqual(asked, ["lock impl_review_waiting", "chats"]);

  asked.length = 0;
  assert.equal(cleanupNoticeOf({ state: "done", cleanup_notice_at: null }, parts), null);
  assert.deepEqual(asked, []);
});
