import { useState } from "react";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import type { TaskStartDraft } from "@shared/tasks/startDraft";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";

/**
 * 取りやめた予約から戻した内容（draft）で頼むボタンを作り直すための key。新しい内容が届いたときと、閉じている間に内容が消えたとき
 * （ほかのウィンドウで始めた・既定に戻した。作り直さないと、消えた内容が欄に残る）に変わる。
 * open の間は変えず、閉じてから入れ替える（書いている途中の文と入れ替えないため）。このポップオーバーで既定に戻した（discard）ときだけは、
 * 欄はもう既定に戻してあるので、閉じても作り直さない（そのあと書いた文を残す）
 */
export function useReturnedDraft(projectId: number, number: number, kind: TaskPromptKind, draft: TaskStartDraft | null, open: boolean): { key: number; discard: () => Promise<void> } {
  const text = draft === null ? null : JSON.stringify(draft);
  const [seen, setSeen] = useState<SeenDraft>({ text, key: 0, discarding: false });
  const now = nextSeenDraft(seen, text, open);
  if (now !== seen) setSeen(now);
  const mark = (discarding: boolean) => setSeen((s) => ({ ...s, discarding }));
  /** 戻した内容を捨てる（［既定に戻す］。ほかのウィンドウの欄も既定に戻る） */
  const discard = async () => {
    // 消えた知らせは、答えより先に届くことがあるので、頼む前に印を付ける
    mark(true);
    try {
      putTaskDetail(projectId, await tasksApi("DELETE /api/projects/:projectId/tasks/:number/start-drafts/:kind", { params: { projectId, number, kind } }));
    } catch (err) {
      mark(false);
      throw err;
    }
  };
  return { key: now.key, discard };
}

/** 最後に見た内容（JSON。なければ null）と、そのときの key */
interface SeenDraft {
  text: string | null;
  key: number;
  /** このポップオーバーで、既定に戻しているところか */
  discarding: boolean;
}

/** 内容が text になったときの、次に覚えるもの（変わらなければ同じもの） */
export function nextSeenDraft(seen: SeenDraft, text: string | null, open: boolean): SeenDraft {
  if (text === seen.text) return seen;
  if (text === null && seen.discarding) return { text, key: seen.key, discarding: false };
  return open ? seen : { text, key: seen.key + 1, discarding: false };
}
