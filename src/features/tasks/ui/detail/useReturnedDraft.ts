import { useState } from "react";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import type { TaskStartDraft } from "@shared/tasks/startDraft";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";

/**
 * 取りやめた予約から戻した内容（draft）で頼むボタンを作り直すための key。新しい内容が届いたときだけ変わる
 * （内容が消えたとき（始めた・既定に戻した）に作り直すと、開いているポップオーバーが閉じるため）。
 * open の間は変えず、閉じてから入れる（書いている途中の文と入れ替えないため）
 */
export function useDraftKey(draft: TaskStartDraft | null, open: boolean): number {
  const text = draft === null ? null : JSON.stringify(draft);
  const [seen, setSeen] = useState({ text, key: 0 });
  const changed = !open && text !== seen.text;
  const now = changed ? { text, key: text === null ? seen.key : seen.key + 1 } : seen;
  if (changed) setSeen(now);
  return now.key;
}

/** 戻した内容を捨てる（［既定に戻す］。ほかのウィンドウの欄も既定に戻る） */
export async function discardStartDraft(projectId: number, number: number, kind: TaskPromptKind): Promise<void> {
  putTaskDetail(projectId, await tasksApi("DELETE /api/projects/:projectId/tasks/:number/start-drafts/:kind", { params: { projectId, number, kind } }));
}
