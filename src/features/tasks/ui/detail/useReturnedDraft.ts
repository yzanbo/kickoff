import { useState } from "react";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import type { TaskStartDraft } from "@shared/tasks/startDraft";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";

/**
 * 取りやめた予約から戻した内容（draft）で頼むボタンを作り直すための key。新しい内容が届いたときと、閉じている間に内容が消えたとき
 * （ほかのウィンドウで始めた・既定に戻した。作り直さないと、消えた内容が欄に残る）に変わる。
 * open の間は変えない: 届いた内容は閉じてから入れ（書いている途中の文と入れ替えないため）、消えたことは覚えるだけにする（このポップオーバーで始めた・既定に戻した）
 */
export function useDraftKey(draft: TaskStartDraft | null, open: boolean): number {
  const text = draft === null ? null : JSON.stringify(draft);
  const [seen, setSeen] = useState<SeenDraft>({ text, key: 0 });
  const now = nextSeenDraft(seen, text, open);
  if (now !== seen) setSeen(now);
  return now.key;
}

/** 最後に見た内容（JSON。なければ null）と、そのときの key */
interface SeenDraft {
  text: string | null;
  key: number;
}

/** 内容が text になったときの、次に覚えるもの（変わらなければ同じもの） */
export function nextSeenDraft(seen: SeenDraft, text: string | null, open: boolean): SeenDraft {
  if (text === seen.text || (open && text !== null)) return seen;
  return { text, key: open ? seen.key : seen.key + 1 };
}

/** 戻した内容を捨てる（［既定に戻す］。ほかのウィンドウの欄も既定に戻る） */
export async function discardStartDraft(projectId: number, number: number, kind: TaskPromptKind): Promise<void> {
  putTaskDetail(projectId, await tasksApi("DELETE /api/projects/:projectId/tasks/:number/start-drafts/:kind", { params: { projectId, number, kind } }));
}
