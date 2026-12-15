import { useEffect, useState } from "react";
import type { StepKind } from "@shared/tasks/steps";
import type { TaskDetail, TaskStep } from "@shared/tasks/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { useReorder } from "@/foundation/ui/kit/drag/useReorder";
import { moveInList } from "@/foundation/ui/lib/moveInList";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail, reloadTaskDetail, updateTaskDetail } from "@/features/tasks/ui/stores";
import { useStepDraftSaving, useStepDraftValue, type StepDraftsController } from "./stepDrafts";
import { reorderInList } from "./taskStepsModel";

/** ステップのドラッグの種類（リストごとに分け、同じリストの中だけで並べ替える） */
const STEP_DRAG_TYPES: Record<StepKind, string> = { run: "application/x-kickoff-task-step", review: "application/x-kickoff-task-review-step" };

const failed = reportFailure("ステップを変えられませんでした");

/**
 * いまの回の 1 つのリスト（kind の steps）の状態と操作: チェック・文をその場で直す・消す・足す・ドラッグで並べ替える（並べ替えは応答を待たずに見せ、
 * 失敗したら読み直す）。応答の 1 件はそのまま店に入れる（一覧の進みも直る）
 */
export function useTaskSteps(projectId: number, detail: TaskDetail, kind: StepKind, steps: readonly TaskStep[], drafts: StepDraftsController) {
  const { number } = detail.task;
  const params = { projectId, number };
  const put = (next: TaskDetail) => putTaskDetail(projectId, next);
  const [editing, setEditing] = useState<number | null>(null);
  const draft = useStepDraftValue(drafts, kind);
  const saving = useStepDraftSaving(drafts, kind);
  const setDraft = (value: string) => drafts.setDraft(kind, value);
  const ids = steps.map((s) => s.id);
  // ステップ欄を折りたたんで入力欄が画面から外れたら、送信中でない書きかけを片付ける
  useEffect(() => () => drafts.clearIdleDraft(kind), [drafts, kind]);

  const reorder = (next: number[]) => {
    updateTaskDetail(projectId, number, (d) => ({ ...d, steps: reorderInList(d.steps, next) }));
    tasksApi("PUT /api/projects/:projectId/tasks/:number/steps/order", { params, body: { ids: next } }).then(put, (e: unknown) => {
      reloadTaskDetail(projectId, number);
      void failed(e);
    });
  };
  // 文を直している間は並べ替えない（欄の中の文字を選ぶドラッグと重ねない）
  const drag = useReorder<number>({
    keys: ids,
    type: STEP_DRAG_TYPES[kind],
    axis: "y",
    can: () => editing === null,
    onMove: (from, to, side) => {
      const next = moveInList(ids, from, to, side);
      if (next) reorder(next);
    },
  });
  const stepParams = (step: TaskStep) => ({ ...params, stepId: step.id });

  return {
    kind,
    steps,
    editing,
    setEditing,
    draft,
    setDraft,
    saving,
    drag,
    toggle: (step: TaskStep, checked: boolean) => void tasksApi("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: stepParams(step), body: { checked } }).then(put, failed),
    saveText: (step: TaskStep, text: string) => {
      setEditing(null);
      void tasksApi("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: stepParams(step), body: { text } }).then(put, failed);
    },
    remove: (step: TaskStep) => void tasksApi("DELETE /api/projects/:projectId/tasks/:number/steps/:stepId", { params: stepParams(step) }).then(put, failed),
    /** 下の欄の文をリストの最後に足す（送信中の二重追加を防ぎ、失敗したら文を欄に戻す） */
    add: () => {
      void drafts.submit(kind, async (text) => {
        try {
          put(await tasksApi("POST /api/projects/:projectId/tasks/:number/steps", { params, body: { text, kind } }));
          return true;
        } catch (e: unknown) {
          void failed(e);
          return false;
        }
      });
    },
  };
}

export type TaskStepsState = ReturnType<typeof useTaskSteps>;
