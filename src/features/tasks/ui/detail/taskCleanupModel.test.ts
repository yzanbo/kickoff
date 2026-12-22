import assert from "node:assert/strict";
import { test } from "vitest";
import { makeWorktree } from "@shared/foundation/testing/data";
import type { TaskLock } from "@shared/tasks/lock";
import { makeTaskSummary } from "@shared/tasks/testing";
import { cleanupChecksOf, cleanupPicksOf, cleanupViewOf } from "./taskCleanupModel";

const lock: TaskLock = { kind: "busy", chat_id: 3, chat_name: "実装", has_queue: false };

test("片付けの知らせの文: 出ていなければ出さず、完了と取消で言葉を変え、戻すボタンに戻す先を書く", () => {
  assert.equal(cleanupViewOf(makeTaskSummary(1, { state: "done" })), null);
  const notice = { back: "impl_review_checking" as const, back_lock: null, chats_working: false };
  assert.deepEqual(cleanupViewOf(makeTaskSummary(1, { state: "done", cleanup_notice: notice })), {
    title: "AI が完了にしました。片付けますか？",
    back: "impl_review_checking",
    undoLabel: "完了にしない（実装後レビュー確認に戻す）",
    undoBlocked: null,
    undoLockChat: null,
    cleanupBlocked: null,
  });
  const cancelled = cleanupViewOf(makeTaskSummary(1, { state: "cancelled", cleanup_notice: { ...notice, back: "spec_writing" } }));
  assert.deepEqual([cancelled?.title, cancelled?.undoLabel], ["AI が取消にしました。片付けますか？", "取消にしない（仕様作成に戻す）"]);
});

test("片付けの知らせのボタン: つないだチャットが作業中は［片付ける］を押せず、戻す先が青で AI が作業中は［完了にしない］にロックと同じ知らせと、そのチャットを開くボタン", () => {
  const working = cleanupViewOf(makeTaskSummary(1, { state: "done", cleanup_notice: { back: "implementing", back_lock: lock, chats_working: true } }));
  assert.equal(working?.cleanupBlocked, "片付けは、AI の作業が終わると選べます");
  assert.equal(working?.undoBlocked, "チャット「実装」で AI が作業中です。止めてから移せます");
  assert.deepEqual(working?.undoLockChat, { chatId: 3, label: "チャット「実装」を開く" });
});

test("片付けの知らせのチェック: 人のダイアログと同じ選び（チャットがあればアーカイブ、残っているワークツリーごとに消す）。選んだ鍵から片付けるものを決める", () => {
  const worktrees = [makeWorktree("/wt/a", { branch: "feat-a" }), makeWorktree("/wt/b", { branch: "feat-b" })];
  const both = { openChats: 2, pinnedChats: 0, worktrees };
  const checks = cleanupChecksOf(both, (w) => w.branch ?? "");
  assert.deepEqual(
    checks.map((c) => [c.label, c.help]),
    [
      ["つないだチャットもアーカイブする", "タスクのチャット 2 件（作業中のものはアーカイブしません）。30 日たつと、ゴミ箱に入ります（その前の 7 日は「もうすぐ消えるチャット」に出ます）。"],
      ["ワークツリー「feat-a」を消す", "片付けたあと、ワークツリーを消すダイアログを出します"],
      ["ワークツリー「feat-b」を消す", "片付けたあと、ワークツリーを消すダイアログを出します"],
    ],
  );
  assert.deepEqual(cleanupPicksOf(both, new Set()), { archive: false, worktrees: [] });
  assert.deepEqual(cleanupPicksOf(both, new Set([checks[0]?.key ?? "", "/wt/b"])), { archive: true, worktrees: [worktrees[1]] });
  // チャットが全部アーカイブ済みならアーカイブのチェックは出さず、前に選んだ鍵が残っていてもアーカイブしない。なくなったワークツリーの鍵も捨てる
  const onlyWorktree = { openChats: 0, pinnedChats: 0, worktrees: worktrees.slice(0, 1) };
  assert.deepEqual(cleanupChecksOf(onlyWorktree, (w) => w.path).map((c) => c.label), ["ワークツリー「/wt/a」を消す"]);
  assert.deepEqual(cleanupPicksOf(onlyWorktree, new Set([checks[0]?.key ?? "", "/wt/b"])), { archive: false, worktrees: [] });
});
