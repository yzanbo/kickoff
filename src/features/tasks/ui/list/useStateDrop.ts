import type { TaskState } from "@shared/chat/chatTask";
import { useDropTargets } from "@/foundation/ui/kit/drag/useDropTargets";
import { cx } from "@/foundation/ui/lib/cx";
import type { TaskDragData } from "@/features/tasks/ui/refDropModel";
import { moveTaskState } from "@/features/tasks/ui/taskActions";
import { TASK_DRAG, useDraggingTask } from "@/features/tasks/ui/taskDrag";
import { draggedTaskOf, stateDropOf, type StateDrop } from "./stateDropModel";
import type { TaskListState } from "./useTaskList";

/**
 * 状態の小見出し（完了確認・完了・取消は大グループの見出し）を、タスクの行の落とし先にする（運ぶ中身は TASK_DRAG だけ。チャット・ノートなどのドラッグは受けない）。key は状態。
 * 受けるのは移せる先と、押せない理由のある先（赤い枠とカーソルの横に理由）。いまの状態・流れでつながっていない先は受けず、見出しを薄くするだけ。
 * 落としたら、落とした時点の判断が ok のときだけ状態のメニューと同じ操作で移す（moveTaskState。確かめのダイアログも同じ）。続けて何件か整理することが多いので、完了確認にしても 1 件の画面は開かない
 */
export function useStateDrop(s: TaskListState) {
  const { projectId } = s;
  const tasks = s.board.data?.tasks ?? [];
  const verdict = (drag: TaskDragData, to: TaskState): StateDrop | null => {
    const task = draggedTaskOf(tasks, projectId, drag);
    return task && stateDropOf(task, to);
  };
  const targets = useDropTargets(
    TASK_DRAG,
    (drag, to: TaskState) => {
      const task = draggedTaskOf(tasks, projectId, drag);
      const v = task && stateDropOf(task, to);
      if (task && v?.kind === "ok") void moveTaskState(projectId, task, v.action, "drag");
    },
    {
      accepts: (drag, to) => {
        const v = verdict(drag, to);
        return v?.kind === "ok" || (v?.kind === "blocked" && v.reason !== null);
      },
      blockedBy: (drag, to) => {
        const v = verdict(drag, to);
        return v?.kind === "blocked" ? v.reason : null;
      },
    },
  );
  const drag = useDraggingTask();
  const dragged = draggedTaskOf(tasks, projectId, drag);
  return {
    /** この一覧のタスクを運んでいるか（全部の大グループと空の状態の見出しも出す） */
    dragging: dragged !== null,
    /** 状態の見出しの入れ物に付けるもの（dim: 落とせない先として薄くする・reason: 見出しに添える落とせない理由） */
    targetOf: (to: TaskState) => {
      const v = dragged && stateDropOf(dragged, to);
      const over = targets.over === to;
      return {
        props: { ...targets.propsFor(to), className: cx("task-state-drop", over && (targets.blockedAt(to) ? "drop-blocked" : "drop-target")), "data-drop-dim": v?.kind === "blocked" ? "" : undefined },
        reason: v?.kind === "blocked" ? v.reason : null,
      };
    },
  };
}

export type StateDrops = ReturnType<typeof useStateDrop>;
export type StateDropTarget = ReturnType<StateDrops["targetOf"]>;
