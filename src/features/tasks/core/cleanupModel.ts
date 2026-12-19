// 片付けの知らせ（AI が完了・取消にしたタスクの 1 件の画面の知らせ）の純粋な決まり: 状態を移したときの印・［完了にしない］で戻す先・要約に載せる形。
// 印を書くのは状態を移す 1 か所（stateEdits の moveInTx）、戻す先のロックとチャットの作業中を集めるのは service.ts（locks.ts とタスクのチャット）
import type { TaskState } from "@shared/chat/chatTask";
import { CLEANUP_NOTICE_STATES, type TaskCleanupNotice } from "@shared/tasks/cleanup";
import type { TaskLock } from "@shared/tasks/lock";
import type { Actor } from "@shared/tasks/types";
import type { TaskRow } from "./db/tasks";

/** tasks に書く片付けの知らせの印 */
export type CleanupMark = Pick<TaskRow, "cleanup_notice_at" | "cleanup_notice_chat_id">;

/** 印のない形（知らせを出していない・片付けた・閉じた） */
export const NO_CLEANUP_MARK: CleanupMark = { cleanup_notice_at: null, cleanup_notice_chat_id: null };

/**
 * 状態を移したときの印（どの移し方でも、移すたびに決め直す）。AI が完了・取消へ入ったら、その時刻とそのチャットで出す（ほかの状態から戻ってもう一度
 * 完了にしたら、また出す）。ほかの移し（人が完了・取消にした・ほかの状態へ移した）では消す（知らせは AI が移した完了・取消のままのあいだだけ出す）
 */
export function cleanupMarkOnMove(to: TaskState, e: { actor: Actor; chatId?: number; now: string }): CleanupMark {
  return e.actor === "ai" && CLEANUP_NOTICE_STATES.includes(to) ? { cleanup_notice_at: e.now, cleanup_notice_chat_id: e.chatId ?? null } : NO_CLEANUP_MARK;
}

/** 状態の履歴の 1 行（移す前と後） */
interface StateMove {
  from: TaskState;
  to: TaskState;
}

/**
 * ［完了にしない］で戻す先（知らせが出ていなければ null）。状態の履歴の最後の行（完了・取消へ移した行）の from。AI がレビュー中から完了にしたときは、
 * 中断で戻した行のあとに戻った先から移した行が続くので、中断で戻った先になる（review_back_state と同じ求め方）。最後の行がいまの状態へ移した行でなければ
 * （印と履歴が食い違う）、戻す先が分からないので出さない
 */
export function cleanupBackOf(t: Pick<TaskRow, "state" | "cleanup_notice_at">, last: () => StateMove | undefined): TaskState | null {
  if (t.cleanup_notice_at === null || !CLEANUP_NOTICE_STATES.includes(t.state)) return null;
  const row = last();
  return row !== undefined && row.to === t.state && row.from !== t.state ? row.from : null;
}

/**
 * 要約に載せる片付けの知らせ（出ていなければ null。戻す先のロックとチャットの作業中は、出ているときだけ求める）。lockOn = 戻す先の状態での、
 * 完了・取消にした AI のチャットとその子孫のロック（戻す先が青でなければ null）・chatsWorking = つないだチャットのどれかが作業中か
 */
export function cleanupNoticeOf(
  t: Pick<TaskRow, "state" | "cleanup_notice_at">,
  parts: { last: () => StateMove | undefined; lockOn: (back: TaskState) => TaskLock | null; chatsWorking: () => boolean },
): TaskCleanupNotice | null {
  const back = cleanupBackOf(t, parts.last);
  return back === null ? null : { back, back_lock: parts.lockOn(back), chats_working: parts.chatsWorking() };
}
