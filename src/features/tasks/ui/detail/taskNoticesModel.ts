// 1 件の画面の「全部済んだので次へ移しますか？」の決まり（「次にやること」の枠が、AI が自分で移さなかったときに出す。ボタンは状態のメニューと同じ移す操作を引く）
import { TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { workFinishOf, type FinishCounts } from "@shared/tasks/flow";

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
