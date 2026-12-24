// 一覧のタスクの行を、状態の小見出し（完了確認・完了・取消は大グループの見出し）へ落として移すときの計算（どの見出しへ落とせるか・空の見出しを足すこと）。
// 落とし先は TaskPhaseSections の StateSection・PhaseSection
import { isAiTurnState, statesOfPhase, TASK_PHASES, type TaskState } from "@shared/chat/chatTask";
import { DONE_ENTRY_NOTE, REVIEW_EXIT_ONLY } from "@shared/tasks/flow";
import { reviewingSideOf } from "@shared/tasks/reviews";
import type { TaskSummary } from "@shared/tasks/types";
import type { PhaseGroupView } from "@/features/tasks/ui/boardModel";
import { moveLockOf, stateActionsOf, type StateAction, type StateActionTask } from "@/features/tasks/ui/taskStateModel";
import type { TaskDragData } from "@/features/tasks/ui/refDropModel";

/**
 * 状態の小見出しへ落としたときの扱い。self = いまの状態（何もしない・印も付けない）、ok = 移す（状態のメニューと同じ操作）、
 * blocked = 落とせない（reason が null なら AI の番（青）の状態で、見出しを薄くするだけ。文があれば押せない理由（ロック中・レビュー中）で、見出しとカーソルの横に出す）
 */
export type StateDrop = { kind: "self" } | { kind: "ok"; action: StateAction } | { kind: "blocked"; reason: string | null };

/**
 * タスクを to の状態の見出しへ落としたときの扱い（移せる先は状態のメニュー stateActionsOf と同じ）。完了へ入るのは完了確認の画面からなので、完了の見出しへ
 * 落としたら完了確認にする（もう完了確認にいれば、その画面から完了にするよう理由を出す）。AI の番（青）の状態へは落とせない
 * （入るのは AI に頼んだときだけ。メニューでは押せない理由を出すが、ドラッグでは見出しを薄くするだけにする）。
 * ロック中のタスクは、どの見出し（完了・取消も）へも落とせない（moveLockOf の文を出す）。レビュー中の理由より先に見る（ロック中は状態のメニューも
 * 文だけで、「終えて確認にする」へも案内できないため）。レビュー中のタスクもどこへも落とせない（抜けるのは状態のメニューの「終えて確認にする」と
 * 「中断して戻す」だけ）。どちらもコアが同じ決まりで断る
 */
export function stateDropOf(task: StateActionTask, to: TaskState): StateDrop {
  if (task.state === to) return { kind: "self" };
  const locked = moveLockOf(task);
  if (locked !== null) return { kind: "blocked", reason: locked };
  if (reviewingSideOf(task.state) !== null) return { kind: "blocked", reason: REVIEW_EXIT_ONLY };
  if (isAiTurnState(to)) return { kind: "blocked", reason: null };
  if (to === "done" && task.state === "done_checking") return { kind: "blocked", reason: DONE_ENTRY_NOTE };
  const target = to === "done" ? "done_checking" : to;
  const action = stateActionsOf(task).find((a) => a.to === target);
  if (!action) return { kind: "blocked", reason: null };
  return action.disabled === null ? { kind: "ok", action } : { kind: "blocked", reason: action.disabled };
}

/** 運んでいるタスクのうち、この一覧のもの（ほかのプロジェクトの一覧から運んだ・一覧にまだない番号なら null。状態の見出しへは落とせない） */
export function draggedTaskOf(tasks: readonly TaskSummary[], projectId: number, drag: TaskDragData | null): TaskSummary | null {
  if (drag === null || drag.projectId !== projectId) return null;
  return tasks.find((t) => t.number === drag.number) ?? null;
}

/**
 * 出す大グループと状態の見出し（all なら、タスクのないものも足して全部を流れの順に出す。false なら phases のまま = 検索の当たりのあるものだけ）。
 * boardView で足さないのは、その空の判定を「見つかりません」と見出しのタスクの一覧（headerTasks）も使うため
 */
export function phaseGroupsFor(phases: readonly PhaseGroupView[], all: boolean): readonly PhaseGroupView[] {
  if (!all) return phases;
  return TASK_PHASES.map((phase) => {
    const shown = phases.find((p) => p.phase === phase)?.states ?? [];
    return { phase, states: statesOfPhase(phase).map((state) => shown.find((g) => g.state === state) ?? { state, tasks: [] }) };
  });
}
