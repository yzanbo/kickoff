// 片付けの純粋な決まり: 知らせの印・知らせを出すか・［完了にしない］で戻す先・使い方ごとの違い・見せたときから変わったか。
// 印を書くのは状態を移す 1 か所（stateMoves の moveInTx）、手順は run.ts
import type { ChatRemoveAction } from "@shared/chat/chatCleanup";
import { isAiTurnState, isClosedState, type TaskState } from "@shared/chat/chatTask";
import { worktreeNameOf, type BranchPick, type ClosingBody, type ClosingFailure, type ClosingResult, type RemoteBranchPick, type WorktreeItem, type WorktreePick } from "@shared/tasks/closing";
import { reviewingSideOf } from "@shared/tasks/reviews";
import { isStepWritingState } from "@shared/tasks/steps";
import type { Actor } from "@shared/tasks/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import { lossGrew, lossUnknown, type WorktreeLoss } from "@shared/worktrees/loss";
import type { TaskRow } from "@/features/tasks/core/db/tasks";

/** tasks に書く片付けの知らせの印 */
export type ClosingMark = Pick<TaskRow, "cleanup_notice_at" | "cleanup_notice_chat_id">;

/** 印のない形（知らせを出していない・片付けた・閉じた） */
export const NO_CLOSING_MARK: ClosingMark = { cleanup_notice_at: null, cleanup_notice_chat_id: null };

/** AI がこの状態へ移したら、知らせの印を付ける（完了は入れない。AI が入るのは、完了のタスクで始めたレビューを中断して戻ったときだけなので） */
const MARKED_STATES: readonly TaskState[] = ["done_checking", "cancelled"];

/** 印のある間だけ知らせを出す状態（完了は、AI が完了にできたころに付いた印の知らせを、人が閉じるまで残すため） */
const NOTICE_STATES: readonly TaskState[] = ["done", "cancelled"];

/**
 * 状態を移したときの印（どの移し方でも、移すたびに決め直す）。AI が MARKED_STATES へ入ったら、その時刻とそのチャットで付ける（ほかの状態から戻って
 * もう一度入ったら、また付ける）。ほかの移しでは消す
 */
export function closingMarkOnMove(to: TaskState, e: { actor: Actor; chatId?: number; now: string }): ClosingMark {
  return e.actor === "ai" && MARKED_STATES.includes(to) ? { cleanup_notice_at: e.now, cleanup_notice_chat_id: e.chatId ?? null } : NO_CLOSING_MARK;
}

/** 印の付いた知らせ（［片付ける］と × のあるもの）が出ているか */
export const showsMarkedNotice = (t: Pick<TaskRow, "state" | "cleanup_notice_at">): boolean => t.cleanup_notice_at !== null && NOTICE_STATES.includes(t.state);

/** 片付けの知らせを出すか（完了確認は、人が移しても控えから取り込んでも完了にできるように、印がなくても出す） */
export const showsClosing = (t: Pick<TaskRow, "state" | "cleanup_notice_at">): boolean => t.state === "done_checking" || showsMarkedNotice(t);

/** 状態の履歴の 1 行（移す前と後） */
interface StateMove {
  from: TaskState;
  to: TaskState;
}

/**
 * 完了確認から戻す先（履歴から分からなければ null）。履歴を新しい順に見て、作業していた状態を探す。終わりの状態（完了・取消・完了確認）を飛ばすのは、
 * 完了から移したときに「完了にしない（完了に戻す）」になるため。レビュー中を飛ばすのは、戻ったあとで中断すると完了確認へ戻り、行き来を繰り返すため。
 * ステップ作成には続きを頼むボタンがなく、戻すと青のまま誰も動かないので、その前の青でない状態にする
 */
export function doneCheckBackOf(newestFirst: Iterable<StateMove>): TaskState | null {
  let fromWriting = false;
  for (const { from } of newestFirst) {
    if (isClosedState(from) || from === "done_checking" || reviewingSideOf(from) !== null) continue;
    if (isStepWritingState(from)) fromWriting = true;
    else if (!fromWriting || !isAiTurnState(from)) return from;
  }
  return null;
}

/**
 * ［完了にしない］［取消にしない］で戻す先（知らせを出していないか、履歴から分からなければ null）。完了確認は doneCheckBackOf。印の付いた知らせは、
 * 履歴の最後の行（完了・取消へ移した行）の from。AI がレビュー中から移したときは、中断で戻した行のあとに戻った先から移した行が続くので、
 * 中断で戻った先になる。最後の行がいまの状態へ移した行でなければ（印と履歴が食い違う）、戻す先が分からない。newestFirst は要る行だけを読む
 */
export function closingBackOf(t: Pick<TaskRow, "state" | "cleanup_notice_at">, newestFirst: () => Iterable<StateMove>): TaskState | null {
  if (t.state === "done_checking") return doneCheckBackOf(newestFirst());
  if (!showsMarkedNotice(t)) return null;
  for (const row of newestFirst()) return row.to === t.state && row.from !== t.state ? row.from : null;
  return null;
}

/** 使い方ごとの違い（手順の中で状態を見て枝分かれさせないため、ここに並べる） */
export interface ClosingRule {
  /** つないだチャットにも印を付け、待っている再開を先に取り消す（false = 残すチャットの作業は止めない。取消の再開は、状態を移したときに取り消す）。
   * 知らせの［片付ける］でも取り消すのは、AI が取消にしたあとで、そのチャットに待ちが残ることがあるため（移した AI のチャットは作業中なので、移したときの取り消しから除く） */
  holdsChats: boolean;
  /** つないだチャットが作業中なら断る（作業が終わるのを待つ使い方なので、しまえずに残ったチャットがあれば、済んだことにもしない） */
  waitsForWorking: boolean;
  /** 確かめのあと、消す前に状態を移す（false = 全部済んでから移す） */
  movesFirst: boolean;
  /** 作業中・使い始めている途中で始められないとき、断らずに出し直す（ダイアログで選び直せるように） */
  reshowsWhenOccupied: boolean;
}

export const CLOSING_RULES: Record<NonNullable<ClosingBody["to"]> | "stay", ClosingRule> = {
  done: { holdsChats: true, waitsForWorking: true, movesFirst: false, reshowsWhenOccupied: false },
  cancelled: { holdsChats: false, waitsForWorking: false, movesFirst: true, reshowsWhenOccupied: true },
  stay: { holdsChats: true, waitsForWorking: true, movesFirst: false, reshowsWhenOccupied: false },
};

export const emptyResult = (): ClosingResult => ({ removed: [], remotes_started: [], dropped: 0, archived: 0, trashed: 0, kept_chats: [], failures: [] });

/** チャットの扱いごとの、結果に数える項目と、できなかったときの種類 */
export const CHAT_CLEANUP_RESULTS = {
  archive: { count: "archived", failure: "archive" },
  delete: { count: "trashed", failure: "trash_chat" },
} as const satisfies Record<ChatRemoveAction, { count: keyof ClosingResult; failure: ClosingFailure["kind"] }>;

/** 調べ直したワークツリー（remains = いまも、このタスクに残っているものとして選ばれるか） */
export interface WorktreeNow extends Pick<WorktreeItem, "folder" | "missing_volume"> {
  worktree: Pick<GitWorktree, "branch" | "path" | "locked">;
  loss: WorktreeLoss;
  remains: boolean;
}

/** 失うものが分からない・増えた理由（どちらでもなければ null） */
function lossReason(subject: string, seen: WorktreeLoss, now: WorktreeLoss, deleteBranch: boolean): string | null {
  const unknown = lossUnknown(now, deleteBranch);
  if (unknown !== null) return `${subject}に失うものがあるか調べられませんでした: ${unknown}`;
  return lossGrew(seen, now, deleteBranch) ? `${subject}を消すと失うものが増えました` : null;
}

/** ワークツリーが見せたときから変わったので、消さずに出し直す理由（消してよければ null。now = もうなければ null） */
export function worktreeReshowReason(pick: WorktreePick, now: WorktreeNow | null): string | null {
  const subject = `ワークツリー「${worktreeNameOf(pick)}」`;
  if (now === null) return `${subject}は、もうありません`;
  if (now.worktree.branch !== pick.branch) return `${subject}のブランチが変わりました`;
  if (now.folder !== pick.folder) return `${subject}のフォルダの様子が変わりました`;
  if (!now.remains) return `${subject}は、いまは片付けられません（ほかのタスクのチャットが使い始めたなど）`;
  if (now.missing_volume !== null) return `${subject}のあるディスク「${now.missing_volume}」が見えません`;
  if (now.worktree.locked) return `${subject}はロックされているので消せません`;
  return lossReason(subject, pick.seen, now.loss, pick.delete_branch);
}

/** ブランチが見せたときから変わったので、消さずに出し直す理由（now = 残っているものとして選ばれなければ null） */
export const branchReshowReason = (pick: BranchPick, now: WorktreeLoss | null): string | null =>
  now === null ? `ブランチ「${pick.branch}」は、もう残っていないか、ほかで使われています` : lossReason(`ブランチ「${pick.branch}」`, pick.seen, now, true);

/** GitHub 側だけに残ったブランチを、消さずに出し直す理由（remains = いまも手元になく、残ったものとして選ばれるか。GitHub 側の様子は、消す直前に裏で確かめる） */
export const remoteReshowReason = (pick: RemoteBranchPick, remains: boolean): string | null =>
  remains ? null : `GitHub 側のブランチ「${pick.request.target.branch}」は、いまは片付けられません（手元に同じ名前のブランチができたなど）`;
