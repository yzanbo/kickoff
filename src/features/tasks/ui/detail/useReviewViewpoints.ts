import { useState } from "react";
import type { ReviewPart, TaskReviewViewpoint } from "@shared/tasks/reviews";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";
import { useAddDraft } from "./addDrafts";

const failed = reportFailure("レビューの観点を変えられませんでした");

/**
 * レビューの 1 つの部分の観点の状態と操作: チェック・文をその場で直す・消す・足す（人はチェック済みの観点も直せる）。
 * 応答の 1 件はそのまま店に入れる（一覧の進みも直る）。part は実装後レビューの部分（仕様レビューは null）
 */
export function useReviewViewpoints(projectId: number, number: number, reviewId: number, part: ReviewPart | null) {
  const params = { projectId, number };
  const put = (d: Parameters<typeof putTaskDetail>[1]) => putTaskDetail(projectId, d);
  const [editing, setEditing] = useState<number | null>(null);
  const { draft, setDraft, saving, saveFailed, submit } = useAddDraft(projectId, number, `review:${reviewId}:${part ?? "all"}`);
  const viewpointParams = (v: TaskReviewViewpoint) => ({ ...params, viewpointId: v.id });

  return {
    editing,
    setEditing,
    draft,
    setDraft,
    saving,
    saveFailed,
    toggle: (v: TaskReviewViewpoint, checked: boolean) =>
      void tasksApi("PATCH /api/projects/:projectId/tasks/:number/viewpoints/:viewpointId", { params: viewpointParams(v), body: { checked } }).then(put, failed),
    saveText: (v: TaskReviewViewpoint, text: string) => {
      setEditing(null);
      void tasksApi("PATCH /api/projects/:projectId/tasks/:number/viewpoints/:viewpointId", { params: viewpointParams(v), body: { text } }).then(put, failed);
    },
    remove: (v: TaskReviewViewpoint) => void tasksApi("DELETE /api/projects/:projectId/tasks/:number/viewpoints/:viewpointId", { params: viewpointParams(v) }).then(put, failed),
    /** 欄の文をこの部分のいちばん下に足す（送信中は重ねて送らず、失敗したら文を欄に残す） */
    add: () => {
      void submit(async (text) => {
        const body = { text, ...(part ? { part } : {}) };
        try {
          put(await tasksApi("POST /api/projects/:projectId/tasks/:number/reviews/:reviewId/viewpoints", { params: { ...params, reviewId }, body }));
          return true;
        } catch (e: unknown) {
          void failed(e);
          return false;
        }
      });
    },
  };
}

export type ReviewViewpointsState = ReturnType<typeof useReviewViewpoints>;
