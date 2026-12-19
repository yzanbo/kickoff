// 1 件の画面の知らせの決まり: 「全部済んだので次へ移しますか？」（部品は TaskNotices.tsx。ボタンは状態のメニューと同じ移す操作を引く）と、
// レビュー確認の知らせの文（部品は TaskReviewFile.tsx）
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import type { ReviewSide } from "@shared/tasks/reviews";
import type { TaskSummary } from "@shared/tasks/types";

/** 全部済んだ知らせ（移す先と文） */
export interface FinishedNotice {
  to: TaskState;
  text: string;
}

/** 数えるものがあり、全部済んでいるか */
const allDone = (done: number, total: number): boolean => total > 0 && done >= total;

const stepsDone = (to: TaskState): FinishedNotice => ({ to, text: `ステップが全部チェック済みです。${TASK_STATE_LABELS[to]}にしますか？` });

/**
 * 作業が全部済んだので次へ移すかを聞く知らせ（出さなければ null）。AI が自分で次へ移さなかったときに、人がそのまま移せるようにする:
 * 実装中でいまの「実装 N」の全部にチェック → 実装後レビュー待ち、実装後レビュー修正中でいまの「直し N」の全部にチェック → 実装後レビュー修正済み、
 * 仕様レビュー修正中で直す指摘（修正の記録の対象）が全部修正済みか見送り → 仕様レビュー修正済み。数えるものがなければ出さない
 */
export function finishedNoticeOf(task: Pick<TaskSummary, "state" | "steps_total" | "steps_checked" | "fix_selected_total" | "fix_selected_done">): FinishedNotice | null {
  switch (task.state) {
    case "implementing":
      return allDone(task.steps_checked, task.steps_total) ? stepsDone("impl_review_waiting") : null;
    case "impl_review_fixing":
      return allDone(task.steps_checked, task.steps_total) ? stepsDone("impl_review_fixed") : null;
    case "spec_review_fixing":
      return allDone(task.fix_selected_done, task.fix_selected_total) ? { to: "spec_review_fixed", text: "直す指摘が全部済みました。仕様レビュー修正済みにしますか？" } : null;
    default:
      return null;
  }
}

/** レビュー確認の知らせの、側ごとの案内（直す範囲に未対応の指摘があるとき・ないとき） */
const REVIEW_CHECK_TEXTS: Record<ReviewSide, { open: string; none: string }> = {
  spec: { open: "直すか、理由を添えて見送ってください。", none: "レビュー結果を確認してください。" },
  impl: { open: "指摘を選んで修正するか、理由を添えて見送ってください。", none: "レビュー結果を確認し、問題がなければ完了にしてください。" },
};

/**
 * レビュー確認の知らせの文（side = 確認の状態の側）。数えるのは直す範囲の未対応（仕様レビュー確認は仕様側だけ、実装後レビュー確認は両方の側）で、
 * 「指摘なし」のバッジ・直すボタンと同じ範囲にする（範囲の外の未対応も数えると、バッジと「N 件あります」が並び、その指摘は直すボタンでも直せないため）
 */
export function reviewCheckNoticeText(side: ReviewSide, task: Pick<TaskSummary, "fix_scope_open_count">): string {
  const open = task.fix_scope_open_count;
  return open > 0 ? `未対応のレビュー指摘が ${open} 件あります。${REVIEW_CHECK_TEXTS[side].open}` : REVIEW_CHECK_TEXTS[side].none;
}
