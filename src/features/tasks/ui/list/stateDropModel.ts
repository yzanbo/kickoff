// 一覧のタスクの行を、状態の小見出しへ落として移すときの計算（どの見出しへ落とせるか・ドラッグの間に出す見出し）。落とし先は TaskListSections の StateSection
import { isAiTurnState, TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { REVIEW_EXIT_ONLY } from "@shared/tasks/flow";
import { reviewingSideOf } from "@shared/tasks/reviews";
import type { TaskSummary } from "@shared/tasks/types";
import type { StateGroupView } from "@/features/tasks/ui/boardModel";
import { moveLockOf, stateActionsOf, type StateAction, type StateActionTask } from "@/features/tasks/ui/taskStateModel";
import type { TaskDragData } from "@/features/tasks/ui/refDropModel";

/**
 * 状態の小見出しへ落としたときの扱い。self = いまの状態（何もしない・印も付けない）、ok = 移す（状態のメニューと同じ操作）、
 * blocked = 落とせない（reason が null なら AI の番（青）の状態で、見出しを薄くするだけ。文があれば押せない理由（ロック中・レビュー中）で、見出しとカーソルの横に出す）
 */
export type StateDrop = { kind: "self" } | { kind: "ok"; action: StateAction } | { kind: "blocked"; reason: string | null };

/**
 * タスクを to の状態の見出しへ落としたときの扱い（移せる先は状態のメニュー stateActionsOf と同じ）。AI の番（青）の状態へは落とせない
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
  const action = stateActionsOf(task).find((a) => a.to === to);
  if (!action) return { kind: "blocked", reason: null };
  return action.disabled === null ? { kind: "ok", action } : { kind: "blocked", reason: action.disabled };
}

/** 運んでいるタスクのうち、この一覧のもの（ほかのプロジェクトの一覧から運んだ・一覧にまだない番号なら null。状態の見出しへは落とせない） */
export function draggedTaskOf(tasks: readonly TaskSummary[], projectId: number, drag: TaskDragData | null): TaskSummary | null {
  if (drag === null || drag.projectId !== projectId) return null;
  return tasks.find((t) => t.number === drag.number) ?? null;
}

/** 出す状態の見出し（ふだんはタスクのある状態だけ。タスクを運んでいる間は、落とす先にするため空の状態も流れの順に出す） */
export function stateGroupsFor(groups: readonly StateGroupView[], dragging: boolean): readonly StateGroupView[] {
  if (!dragging) return groups;
  return TASK_STATES.map((state) => groups.find((g) => g.state === state) ?? { state, tasks: [] });
}
