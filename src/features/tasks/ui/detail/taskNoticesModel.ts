// 1 件の画面の知らせの決まり: 「全部済んだので次へ移しますか？」（部品は TaskNotices.tsx。ボタンは状態のメニューと同じ移す操作を引く）と、
// レビュー確認の知らせの文（部品は TaskReviewFile.tsx）
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { workFinishOf, type FinishCounts } from "@shared/tasks/flow";
import type { ReviewSide } from "@shared/tasks/reviews";
import type { TaskSummary } from "@shared/tasks/types";

/** 全部済んだ知らせ（移す先と文） */
export interface FinishedNotice {
  to: TaskState;
  text: string;
}

/**
 * 作業が全部済んだので次へ移すかを聞く知らせ（出さなければ null）。AI が自分で次へ移さなかったときに、人がそのまま移せるようにする。
 * 全部済んだかと移す先は、AI への案内と同じ workFinishOf（実装中は「実装 N」のステップ、仕様レビュー修正中は ☑ の付いた指摘、
 * 実装後レビュー修正中は「修正 N」のステップと ☑ の付いた指摘の両方）
 */
export function finishedNoticeOf(task: FinishCounts): FinishedNotice | null {
  const finished = workFinishOf(task)?.finished ?? null;
  return finished === null ? null : { to: finished.to, text: `${finished.text}。${TASK_STATE_LABELS[finished.to]}にしますか？` };
}

/** レビュー確認の知らせの、側ごとの案内（直す範囲に未対応の指摘があるとき・ないとき） */
const REVIEW_CHECK_TEXTS: Record<ReviewSide, { open: string; none: string }> = {
  spec: { open: "直すか、理由を添えて見送ってください。", none: "レビュー結果を確認してください。" },
  impl: { open: "指摘を選んで修正するか、理由を添えて見送ってください。", none: "レビュー結果を確認し、問題がなければ完了確認へ進めてください。" },
};

/**
 * レビュー確認の知らせの文（side = 確認の状態の側）。数えるのは直す範囲の未対応（仕様レビュー確認は仕様側だけ、実装後レビュー確認は両方の側）で、
 * 「指摘なし」のバッジ・直すボタンと同じ範囲にする（範囲の外の未対応も数えると、バッジと「N 件あります」が並び、その指摘は直すボタンでも直せないため）
 */
export function reviewCheckNoticeText(side: ReviewSide, task: Pick<TaskSummary, "fix_scope_open_count">): string {
  const open = task.fix_scope_open_count;
  return open > 0 ? `未対応のレビュー指摘が ${open} 件あります。${REVIEW_CHECK_TEXTS[side].open}` : REVIEW_CHECK_TEXTS[side].none;
}
