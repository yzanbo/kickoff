import { useState } from "react";
import type { TaskDetail, TaskStep } from "@shared/tasks/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { useReorder } from "@/foundation/ui/kit/drag/useReorder";
import { moveInList } from "@/foundation/ui/lib/moveInList";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail, reloadTaskDetail, updateTaskDetail } from "@/features/tasks/ui/stores";

/** ステップのドラッグの種類（同じ欄の中だけで並べ替える） */
const STEP_DRAG_TYPE = "application/x-kickoff-task-step";

const failed = reportFailure("ステップを変えられませんでした");

/**
 * ステップの欄の状態と操作: チェック・文をその場で直す・消す・足す・ドラッグで並べ替える（並べ替えは応答を待たずに見せ、失敗したら読み直す）。
 * 応答の 1 件はそのまま店に入れる（一覧の進みも直る）
 */
export function useTaskSteps(projectId: number, detail: TaskDetail) {
  const { number } = detail.task;
  const params = { projectId, number };
  const put = (next: TaskDetail) => putTaskDetail(projectId, next);
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const ids = detail.steps.map((s) => s.id);

  const reorder = (next: number[]) => {
    updateTaskDetail(projectId, number, (d) => ({ ...d, steps: next.flatMap((id) => d.steps.filter((s) => s.id === id)) }));
    tasksApi("PUT /api/projects/:projectId/tasks/:number/steps/order", { params, body: { ids: next } }).then(put, (e: unknown) => {
      reloadTaskDetail(projectId, number);
      void failed(e);
    });
  };
  // 文を直している間は並べ替えない（欄の中の文字を選ぶドラッグと重ねない）
  const drag = useReorder<number>({
    keys: ids,
    type: STEP_DRAG_TYPE,
    axis: "y",
    can: () => editing === null,
    onMove: (from, to, side) => {
      const next = moveInList(ids, from, to, side);
      if (next) reorder(next);
    },
  });
  const stepParams = (step: TaskStep) => ({ ...params, stepId: step.id });

  return {
    steps: detail.steps,
    editing,
    setEditing,
    draft,
    setDraft,
    drag,
    toggle: (step: TaskStep, checked: boolean) => void tasksApi("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: stepParams(step), body: { checked } }).then(put, failed),
    saveText: (step: TaskStep, text: string) => {
      setEditing(null);
      void tasksApi("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: stepParams(step), body: { text } }).then(put, failed);
    },
    remove: (step: TaskStep) => void tasksApi("DELETE /api/projects/:projectId/tasks/:number/steps/:stepId", { params: stepParams(step) }).then(put, failed),
    /** 下の欄の文を最後に足す（失敗したら文を欄に戻す） */
    add: () => {
      const text = draft.trim();
      if (!text) return;
      setDraft("");
      void tasksApi("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text } }).then(put, (e: unknown) => {
        setDraft(text);
        void failed(e);
      });
    },
  };
}

export type TaskStepsState = ReturnType<typeof useTaskSteps>;
