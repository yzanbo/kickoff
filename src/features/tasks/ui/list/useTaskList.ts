import { hasStateHeads, TASK_PHASES, TASK_STATES, taskPhaseOf } from "@shared/chat/chatTask";
import type { TaskSummary } from "@shared/tasks/types";
import { useTaskChatStates } from "@/features/tasks/ui/useTaskChatStates";
import type { TaskScreenView } from "@/features/tasks/ui/useTaskScreen";
import { foldKey } from "./foldModel";
import { useTaskFolds } from "./useTaskFolds";

const NO_TASKS: readonly TaskSummary[] = [];

/**
 * タスクの一覧の状態と操作: 画面の状態と操作（useTaskScreen）に、まとまりの開閉（検索の間は開いて見せ、目立たせる行のまとまりは一時的に開く。./useTaskFolds.ts）と
 * 行の点（つながるチャットの状態。チャットの一覧の店から）を足す
 */
export function useTaskList(screen: TaskScreenView) {
  const { projectId, board, searching, windowed, visibleIds, highlighted } = screen;
  const headings = board.data?.candidate_headings ?? [];
  const keys = [
    ...[foldKey.pending(projectId), foldKey.closed(projectId)],
    ...headings.map((h) => foldKey.heading(projectId, h)),
    ...TASK_PHASES.map((p) => foldKey.phase(projectId, p)),
    ...TASK_STATES.filter((s) => hasStateHeads(taskPhaseOf(s))).map((s) => foldKey.state(projectId, s)),
  ];
  const folds = useTaskFolds({ projectId, keys, searching, windowed, tasks: board.data?.tasks ?? NO_TASKS, visible: visibleIds, highlighted });
  const { chatStates } = useTaskChatStates(projectId);
  return {
    ...screen,
    /** タスクの番号 → つながるチャット（アーカイブしていないもの）の状態（行の点） */
    chatStates,
    /** まとまりが開いて見えるか（useTaskFolds） */
    isOpen: folds.isOpen,
    /** 見出しを押したとき（useTaskFolds） */
    toggle: folds.toggle,
  };
}

export type TaskListState = ReturnType<typeof useTaskList>;
