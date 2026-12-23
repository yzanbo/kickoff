import { useState } from "react";
import type { TaskDetail, TaskStep } from "@shared/tasks/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { useReorder } from "@/foundation/ui/kit/drag/useReorder";
import { moveInList } from "@/foundation/ui/lib/moveInList";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail, reloadTaskDetail, updateTaskDetail } from "@/features/tasks/ui/stores";
import { stepDraftBody, useAddDraft } from "./addDrafts";
import { moveGoalTo, reorderInList, splitDoneSteps, type StepEditing, type StepListView } from "./taskStepsModel";

const failed = reportFailure("ステップを変えられませんでした");

/**
 * 1 つのリスト（view）の状態と操作: チェック・文をその場で直す・完了条件にする・消す・足す・ドラッグで並べ替える（並べ替えと完了条件は応答を待たずに見せ、
 * 失敗したら読み直す）。応答の 1 件はそのまま店に入れる（一覧の進みも直る）
 */
export function useTaskSteps(projectId: number, detail: TaskDetail, view: StepListView) {
  const { number } = detail.task;
  const params = { projectId, number };
  const put = (next: TaskDetail) => putTaskDetail(projectId, next);
  const reloadOnFail = (e: unknown) => {
    reloadTaskDetail(projectId, number);
    void failed(e);
  };
  const [editing, setEditing] = useState<StepEditing | null>(null);
  const { target } = view;
  const { draft, setDraft, saving, saveFailed, submit } = useAddDraft(projectId, number, target);
  // 済んだステップを畳んでいても、リストの全部の ID で並べ替える（コアは渡した ID を先頭に寄せるので、見えている行だけを送ると順が変わる）
  const ids = view.steps.map((s) => s.id);

  const reorder = (next: number[]) => {
    updateTaskDetail(projectId, number, (d) => ({ ...d, steps: reorderInList(d.steps, next) }));
    tasksApi("PUT /api/projects/:projectId/tasks/:number/steps/order", { params, body: { ids: next } }).then(put, reloadOnFail);
  };
  // 文を直している間は並べ替えない（欄の中の文字を選ぶドラッグと重ねない）。種類はリストごとに分け、同じリストの中だけで並べ替える
  const drag = useReorder<number>({
    keys: ids,
    type: `application/x-kickoff-task-step-${view.key}`,
    axis: "y",
    can: () => editing === null,
    onMove: (from, to, side) => {
      const next = moveInList(ids, from, to, side);
      if (next) reorder(next);
    },
  });
  const stepParams = (step: TaskStep) => ({ ...params, stepId: step.id });

  return {
    editing: editing?.id ?? null,
    /** その行の文を直し始める（null = やめる） */
    edit: (step: TaskStep | null) => setEditing(step && { id: step.id, done: step.checked_at !== null }),
    ...splitDoneSteps(view.steps, editing),
    draft,
    setDraft,
    saving,
    saveFailed,
    drag,
    toggle: (step: TaskStep, checked: boolean) => void tasksApi("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: stepParams(step), body: { checked } }).then(put, failed),
    saveText: (step: TaskStep, text: string) => {
      setEditing(null);
      void tasksApi("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: stepParams(step), body: { text } }).then(put, failed);
    },
    /** その行を完了条件にする（前の行の完了条件は外れる。並びは変えない） */
    setGoal: (step: TaskStep) => {
      updateTaskDetail(projectId, number, (d) => ({ ...d, steps: moveGoalTo(d.steps, step) }));
      void tasksApi("PATCH /api/projects/:projectId/tasks/:number/steps/:stepId", { params: stepParams(step), body: { goal: true } }).then(put, reloadOnFail);
    },
    remove: (step: TaskStep) => void tasksApi("DELETE /api/projects/:projectId/tasks/:number/steps/:stepId", { params: stepParams(step) }).then(put, failed),
    /** 下の欄の文を、そのリストの完了条件の行の上（なければいちばん下）に足す（送信中の二重追加を防ぎ、成功するまで文を残す） */
    add: () => {
      void submit(async (text) => {
        try {
          put(await tasksApi("POST /api/projects/:projectId/tasks/:number/steps", { params, body: stepDraftBody(target, text) }));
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
