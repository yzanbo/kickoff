import assert from "node:assert/strict";
import { test } from "vitest";
import type { ClosingResult, TaskClosing } from "@shared/tasks/closing";
import type { TaskLock } from "@shared/tasks/lock";
import { makeTaskSummary } from "@shared/tasks/testing";
import { closingNoticeViewOf } from "./closingNoticeModel";

const closing = (patch: Partial<TaskClosing> = {}): TaskClosing => ({ back: "impl_review_checking", back_lock: null, working: [], waiting: 0, running: false, last: null, ...patch });
const viewOf = (state: "done_checking" | "done" | "cancelled", patch?: Partial<TaskClosing>) => closingNoticeViewOf(makeTaskSummary(1, { state, closing: closing(patch) }));

test("知らせの文: 出ていなければ出さず、完了と取消で言葉を変え、戻すボタンに戻す先を書く。戻す先が分からなければ、戻すボタンだけ出さない", () => {
  assert.equal(closingNoticeViewOf(makeTaskSummary(1, { state: "done" })), null);
  const done = viewOf("done");
  assert.deepEqual([done?.title, done?.undo?.label, done?.dismissable, done?.to], ["AI が完了にしました。片付けますか？", "完了にしない（実装後レビュー確認に戻す）", true, null]);
  const cancelled = viewOf("cancelled", { back: "spec_writing" });
  assert.deepEqual([cancelled?.title, cancelled?.undo?.label], ["AI が取消にしました。片付けますか？", "取消にしない（仕様作成に戻す）"]);
  assert.equal(viewOf("cancelled", { back: null })?.undo, null);
});

test("完了確認: 人の番の色で、［完了にする］を出し、× は出さない。戻す先が青なら自動では再開しないこと、消したものがあれば片付け済みであることを添える", () => {
  const view = viewOf("done_checking", { back: "impl_review_fixed" });
  assert.deepEqual([view?.tone, view?.title, view?.to, view?.submitLabel, view?.dismissable], ["review", "結果を確かめて、完了にしますか？", "done", "完了にする", false]);
  assert.deepEqual([view?.undo?.label, view?.undo?.notes], ["完了にしない（実装後レビュー修正済みに戻す）", []]);
  assert.equal(viewOf("done_checking", { back: null })?.undo, null);
  assert.equal(viewOf("done_checking", { working: [{ id: 3, name: "実装" }] })?.blocked, "AI の作業が終わると、完了にできます");
  const last: ClosingResult = { removed: [{ kind: "worktree", name: "feat", branch_deleted: false }], remotes_started: [], dropped: 0, archived: 0, kept_chats: [], failures: [] };
  assert.deepEqual(viewOf("done_checking", { back: "implementing", last })?.undo?.notes, ["戻しても、AI の作業は自動では再開しません", "ワークツリーは片付け済みです"]);
});

test("作業中: つないだチャットが作業中なら［片付ける］を押せず、そのチャットを開くボタンを出す。戻す先が青で AI が作業中なら、戻すボタンも押せない", () => {
  const lock: TaskLock = { kind: "busy", chat_id: 3, chat_name: "実装", has_queue: false };
  const view = viewOf("done", { back: "implementing", back_lock: lock, working: [{ id: 3, name: "実装" }] });
  assert.equal(view?.blocked, "片付けは、AI の作業が終わると選べます");
  assert.deepEqual(view?.workingChats, [{ chatId: 3, label: "チャット「実装」を開く" }]);
  // 同じチャットを開くボタンは 2 つ出さない
  assert.deepEqual([view?.undo?.blocked, view?.undo?.openChat], ["チャット「実装」で AI が作業中です。止めてから移せます", null]);
  assert.deepEqual(viewOf("done", { back: "implementing", back_lock: lock })?.undo?.openChat, { chatId: 3, label: "チャット「実装」を開く" });
});
