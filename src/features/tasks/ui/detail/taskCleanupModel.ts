// 片付けの知らせ（AI が完了・取消にしたタスクの 1 件の画面）の文・チェック・ボタンを押せるかの決まり。部品は TaskCleanupNotice.tsx、
// 出すか・戻す先・作業中はコアが要約の cleanup_notice に載せる
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import type { GitWorktree } from "@shared/foundation/workplace";
import { CLEANUP_WAIT_NOTE } from "@shared/tasks/cleanup";
import { lockMoveNotice } from "@shared/tasks/lock";
import type { TaskSummary } from "@shared/tasks/types";
import { ARCHIVE_CHATS_LABEL, archiveChatsHelp, lockChatOpenOf, type ClosingChoices, type LockChatOpen } from "@/features/tasks/ui/taskStateModel";

/** 知らせの見た目（文・戻すボタン・押せない理由） */
export interface CleanupView {
  title: string;
  /** ［完了にしない（〇〇に戻す）］で戻す先と、ボタンの文 */
  back: TaskState;
  undoLabel: string;
  /** ［完了にしない］を押せない理由（戻す先が青で、完了・取消にした AI のチャットかその子孫が作業中。ロックと同じ文。押せれば null） */
  undoBlocked: string | null;
  /** ［完了にしない］を押せないときに横に出す、作業中のチャットを開くボタン（押せれば null） */
  undoLockChat: LockChatOpen | null;
  /** ［片付ける］を押せない理由（つないだチャットが作業中。知らせの中にも文で出す。押せれば null） */
  cleanupBlocked: string | null;
}

/** 知らせの見た目（出ていなければ null）。完了と取消で言葉だけを変える */
export function cleanupViewOf(task: Pick<TaskSummary, "state" | "cleanup_notice">): CleanupView | null {
  const notice = task.cleanup_notice;
  if (notice === null) return null;
  const word = task.state === "cancelled" ? "取消" : "完了";
  return {
    title: `AI が${word}にしました。片付けますか？`,
    back: notice.back,
    undoLabel: `${word}にしない（${TASK_STATE_LABELS[notice.back]}に戻す）`,
    undoBlocked: notice.back_lock === null ? null : lockMoveNotice(notice.back_lock),
    undoLockChat: notice.back_lock === null ? null : lockChatOpenOf(notice.back_lock),
    cleanupBlocked: notice.chats_working ? CLEANUP_WAIT_NOTE : null,
  };
}

/** 知らせのチェック 1 つ（key = 選びの鍵。アーカイブは ARCHIVE_KEY、ワークツリーはそのパス） */
export interface CleanupCheck {
  key: string;
  label: string;
  help: string;
}

/** 「つないだチャットもアーカイブする」の鍵（ワークツリーの鍵は絶対パスなので重ならない） */
const ARCHIVE_KEY = "archive";

/**
 * 知らせのチェック（どれもはじめは外れている。人の完了・取消のダイアログと同じ選び）: アーカイブしていないタスクのチャットがあれば
 * 「つないだチャットもアーカイブする」、残っているワークツリーごとに「ワークツリー「…」を消す」（片付けたあと、いつものワークツリーを消すダイアログを出す）
 */
export function cleanupChecksOf(c: ClosingChoices, labelOf: (w: GitWorktree) => string): CleanupCheck[] {
  return [
    ...(c.openChats > 0 ? [{ key: ARCHIVE_KEY, label: ARCHIVE_CHATS_LABEL, help: archiveChatsHelp(c.openChats) }] : []),
    ...c.worktrees.map((w) => ({ key: w.path, label: `ワークツリー「${labelOf(w)}」を消す`, help: "片付けたあと、ワークツリーを消すダイアログを出します" })),
  ];
}

/** 選んだ鍵から、片付けるもの（いまの選びにない鍵は捨てる。チャットやワークツリーが先に消えたとき） */
export function cleanupPicksOf(c: ClosingChoices, picked: ReadonlySet<string>): { archive: boolean; worktrees: GitWorktree[] } {
  return { archive: c.openChats > 0 && picked.has(ARCHIVE_KEY), worktrees: c.worktrees.filter((w) => picked.has(w.path)) };
}
