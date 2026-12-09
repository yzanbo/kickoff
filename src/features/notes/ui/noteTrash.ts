// ノートをゴミ箱に入れる前の確かめ（ノートのタブの操作と、ほかの機能の一覧から入れるときで同じもの）
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { baseName } from "@shared/foundation/path";
import type { NoteArea } from "@shared/notes/areas";
import { reportFailure, type ConfirmOptions } from "@/foundation/ui/kit/ask";
import { confirmUnlessSkipped } from "@/foundation/ui/kit/confirmUnlessSkipped";
import { mapTabs } from "@/features/panel/ui";
import { isCommonProjectId } from "@/features/projects/ui";
import { showTrashedToast } from "@/features/trash/ui";
import { notesApi } from "./api";
import { confirmLeaveNotesUnder } from "./noteLeave";
import { trashedNoteTab } from "./notePanel";
import { storage } from "./storage";
import { invalidateNoteList } from "./store";

/** ゴミ箱に入れる前の確かめの、戻せる期間と場所（共通のノートはプロジェクトの「ゴミ箱」の画面がないので、欄の「…」から開く。AI に見せないノートは AI に渡さない別の置き場に入る） */
export function trashNotice(projectId: number, area: NoteArea): string {
  const where = isCommonProjectId(projectId) ? "共通のノートの欄の「…」の「ゴミ箱を開く」" : "プロジェクトの「ゴミ箱」";
  const hidden = area === "ai_hidden" ? "（AI に読ませない置き場）" : "";
  return `Kickoff のゴミ箱${hidden}に ${TRASH_KEEP_DAYS} 日入り、その間は${where}から戻せます。`;
}

/**
 * ゴミ箱に入れる前の確かめ（やめたら false）。「次からは確かめずにゴミ箱に入れる」で切れる（notes:confirm-trash。ゴミ箱から戻せ、「元に戻す」の知らせも出るため）。
 * 1 件とまとめて、ほかの機能の一覧からの、どれでも同じ設定を使う
 */
export const confirmTrash = (options: ConfirmOptions) =>
  confirmUnlessSkipped(storage.settings.confirmTrash, { ...options, confirmLabel: "ゴミ箱に入れる", danger: true }, { label: "次からは確かめずにゴミ箱に入れる", backIn: "ノート" });

/**
 * ふつうのノートを 1 つ、ほかの機能の一覧からゴミ箱に入れる（ノートのタブと同じく、確かめ・書きかけの確かめのあとに入れ、開いているタブを閉じて「元に戻す」の知らせを出す）。
 * 入れたら true（やめた・失敗したら false。失敗はお知らせで出す）
 */
export async function trashNote(projectId: number, path: string): Promise<boolean> {
  const ok = await confirmTrash({ title: `「${baseName(path)}」をゴミ箱に入れますか？`, message: trashNotice(projectId, "notes") });
  if (!ok || !(await confirmLeaveNotesUnder(projectId, "notes", path))) return false;
  try {
    const { trash_id } = await notesApi("DELETE /api/projects/:projectId/note", { params: { projectId }, query: { path } });
    invalidateNoteList(projectId);
    mapTabs("note", trashedNoteTab(projectId, "notes", path));
    showTrashedToast(trash_id, baseName(path));
    return true;
  } catch (e) {
    void reportFailure("ゴミ箱に入れられませんでした")(e);
    return false;
  }
}
