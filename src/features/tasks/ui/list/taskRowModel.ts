// タスクの行（一覧の行と取り込み待ちの行）の計算: 進みの数に乗せた文・背景に塗る進み・完了待ちの文
import { openWaitsOf, waitsTip } from "@shared/chat/chatWaits";
import { progressCountText } from "@shared/chat/chatProgress";
import { stepProgress } from "@shared/tasks/flow";
import { progressKindOf, progressNameOf, progressRatioOf, type ProgressKind } from "@shared/tasks/steps";
import type { TaskSummary } from "@shared/tasks/types";
import { rowWaitTexts, WAITS_ENDED_LABEL } from "@shared/tasks/waits";
import type { RowProgressValue } from "@/foundation/ui/kit/RowProgress";

/** 進みの数の意味（数の後ろの括弧。分子 / 分母） */
const COUNT_NOTES: Record<ProgressKind, string> = {
  viewpoints: "確認済み / 全部",
  fix_targets: "修正済みか見送り / 全部",
  list: "チェック済み / 全部",
};

/**
 * 進みの数に乗せた文（「実装 2 のステップ 3/5（チェック済み / 全部）」「仕様レビューの観点 1/4（確認済み / 全部）」「直す指摘 1/3（修正済みか見送り / 全部）」）。
 * 数えているものを言う。出さない状態と、数えるものがなければ null
 */
export function progressTipOf(task: Pick<TaskSummary, "state" | "steps_checked" | "steps_total" | "steps_list">): string | null {
  const kind = progressKindOf(task.state);
  const progress = stepProgress(task.steps_checked, task.steps_total);
  const name = progressNameOf(task.state, task.steps_list);
  return kind !== null && progress !== null && name !== null ? `${name} ${progress}（${COUNT_NOTES[kind]}）` : null;
}

/** 行の背景に塗る進み（割合と、チャットの行と同じ読み上げの文。割合を出さない状態と、数えるものがなければ null） */
export function rowFillOf(task: Pick<TaskSummary, "state" | "steps_checked" | "steps_total" | "steps_list">): RowProgressValue | null {
  const ratio = progressRatioOf(task.state, task.steps_checked, task.steps_total);
  const name = progressNameOf(task.state, task.steps_list);
  return ratio !== null && name !== null ? { ratio, label: progressCountText({ name, checked: task.steps_checked, total: task.steps_total }) } : null;
}

/** 名前の下に出す完了待ちの行（tip = 乗せた文。取消・見つからない相手と、まだ済んでいない相手を並べる。出すものがなければ null） */
export function rowWaitsOf(task: Pick<TaskSummary, "state" | "waits" | "waits_ended">): { text: string; tip: string | undefined; ended: boolean } | null {
  const open = openWaitsOf(task);
  if (open.length > 0) return { text: rowWaitTexts(open).join(" · "), tip: waitsTip(open), ended: false };
  return task.waits_ended ? { text: WAITS_ENDED_LABEL, tip: undefined, ended: true } : null;
}
