// 片付けの純粋な決まり: 知らせの印・知らせを出すか・［完了にしない］で戻す先・使い方ごとの違い・見せたときから変わったか。
// 印を書くのは状態を移す 1 か所（stateMoves の moveInTx）、手順は run.ts
import type { TaskState } from "@shared/chat/chatTask";
import { worktreeNameOf, type ClosingBody, type ClosingPick, type ClosingResult } from "@shared/tasks/closing";
import type { Actor } from "@shared/tasks/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import { lossGrew, lossUnknown, type WorktreeLoss } from "@shared/worktrees/loss";
import type { TaskRow } from "@/features/tasks/core/db/tasks";

/** tasks に書く片付けの知らせの印 */
export type ClosingMark = Pick<TaskRow, "cleanup_notice_at" | "cleanup_notice_chat_id">;

/** 印のない形（知らせを出していない・片付けた・閉じた） */
export const NO_CLOSING_MARK: ClosingMark = { cleanup_notice_at: null, cleanup_notice_chat_id: null };

/** AI がこの状態へ移したら、知らせの印を付ける */
const MARKED_STATES: readonly TaskState[] = ["done", "cancelled"];

/** 印のある間、知らせを出す状態 */
const NOTICE_STATES: readonly TaskState[] = ["done", "cancelled"];

/**
 * 状態を移したときの印（どの移し方でも、移すたびに決め直す）。AI が MARKED_STATES へ入ったら、その時刻とそのチャットで付ける（ほかの状態から戻って
 * もう一度入ったら、また付ける）。ほかの移しでは消す
 */
export function closingMarkOnMove(to: TaskState, e: { actor: Actor; chatId?: number; now: string }): ClosingMark {
  return e.actor === "ai" && MARKED_STATES.includes(to) ? { cleanup_notice_at: e.now, cleanup_notice_chat_id: e.chatId ?? null } : NO_CLOSING_MARK;
}

/** 片付けの知らせを出すか */
export const showsClosing = (t: Pick<TaskRow, "state" | "cleanup_notice_at">): boolean => t.cleanup_notice_at !== null && NOTICE_STATES.includes(t.state);

/** 状態の履歴の 1 行（移す前と後） */
interface StateMove {
  from: TaskState;
  to: TaskState;
}

/**
 * ［完了にしない］で戻す先（知らせを出していなければ null）。状態の履歴の最後の行（完了・取消へ移した行）の from。AI がレビュー中から移したときは、
 * 中断で戻した行のあとに戻った先から移した行が続くので、中断で戻った先になる。最後の行がいまの状態へ移した行でなければ
 * （印と履歴が食い違う）、戻す先が分からないので出さない
 */
export function closingBackOf(t: Pick<TaskRow, "state" | "cleanup_notice_at">, last: () => StateMove | undefined): TaskState | null {
  if (!showsClosing(t)) return null;
  const row = last();
  return row !== undefined && row.to === t.state && row.from !== t.state ? row.from : null;
}

/** 使い方ごとの違い（手順の中で状態を見て枝分かれさせないため、ここに並べる） */
export interface ClosingRule {
  /** つないだチャットにも印を付け、待っている再開を先に取り消す（false = 残すチャットの作業は止めない。取消の再開は、状態を移したときに取り消す） */
  holdsChats: boolean;
  /** つないだチャットが作業中なら断る */
  waitsForWorking: boolean;
  /** 確かめのあと、消す前に状態を移す（false = 全部済んでから移す） */
  movesFirst: boolean;
  /** 作業中・使い始めている途中で始められないとき、断らずに出し直す（ダイアログで選び直せるように） */
  reshowsWhenOccupied: boolean;
}

export const CLOSING_RULES: Record<NonNullable<ClosingBody["to"]> | "stay", ClosingRule> = {
  done: { holdsChats: true, waitsForWorking: true, movesFirst: false, reshowsWhenOccupied: false },
  cancelled: { holdsChats: false, waitsForWorking: false, movesFirst: true, reshowsWhenOccupied: true },
  stay: { holdsChats: false, waitsForWorking: true, movesFirst: false, reshowsWhenOccupied: false },
};

export const emptyResult = (): ClosingResult => ({ removed: [], dropped: 0, archived: 0, kept_chats: [], failures: [] });

/** 見せたときから変わったので、消さずに出し直す理由（消してよければ null。now = いまの一覧の行と、調べ直した失うもの。もうなければ null） */
export function reshowReasonOf(pick: ClosingPick, now: { worktree: Pick<GitWorktree, "branch" | "path" | "locked">; loss: WorktreeLoss } | null): string | null {
  if (now === null) return `ワークツリー「${worktreeNameOf(pick)}」は、もうありません`;
  const name = worktreeNameOf(now.worktree);
  if (now.worktree.branch !== pick.branch) return `ワークツリー「${worktreeNameOf(pick)}」のブランチが変わりました`;
  if (now.worktree.locked) return `ワークツリー「${name}」はロックされているので消せません`;
  const unknown = lossUnknown(now.loss, pick.delete_branch);
  if (unknown !== null) return `ワークツリー「${name}」に失うものがあるか調べられませんでした: ${unknown}`;
  return lossGrew(pick.seen, now.loss, pick.delete_branch) ? `ワークツリー「${name}」を消すと失うものが増えました` : null;
}
