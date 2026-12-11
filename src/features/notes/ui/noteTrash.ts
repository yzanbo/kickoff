// ノートをゴミ箱に入れる手順（ノートのタブの操作と、ほかの機能の一覧から入れるときで同じもの）
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { baseName } from "@shared/foundation/path";
import { areaField, type NoteArea } from "@shared/notes/areas";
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
 * 確かめのあとの 1 つ分（1 件とまとめての両方で同じ）。開いているノートの書きかけを聞いてから入れ、開いているタブ（右の欄・別ウィンドウも）を閉じる。
 * 戻せる ID を返す（書きかけの確かめでやめたら null。失敗は投げる）
 */
export async function moveNoteToTrash(projectId: number, area: NoteArea, path: string): Promise<string | null> {
  if (!(await confirmLeaveNotesUnder(projectId, area, path))) return null;
  const { trash_id } = await notesApi("DELETE /api/projects/:projectId/note", { params: { projectId }, query: { path, ...areaField(area) } });
  mapTabs("note", trashedNoteTab(projectId, area, path));
  return trash_id;
}

/**
 * ノート・フォルダ（dir）を 1 つゴミ箱に入れる。確かめの文はどこから入れても同じ（フォルダなら中のノートも入ると添える）。
 * contents はフォルダの中身の言い方を差し替える（tasks のタスク候補のフォルダが、中の候補の数を出す）。
 * 入れたら一覧を取り直して「元に戻す」の知らせを出し、true を返す（やめた・失敗したら false。失敗はお知らせで出す）
 */
export async function trashNote(projectId: number, area: NoteArea, path: string, dir: boolean, contents = "中のノートもすべてゴミ箱に入ります。"): Promise<boolean> {
  const ok = await confirmTrash({
    title: dir ? `フォルダ「${baseName(path)}」をゴミ箱に入れますか？` : `「${baseName(path)}」をゴミ箱に入れますか？`,
    message: `${dir ? contents : ""}${trashNotice(projectId, area)}`,
  });
  if (!ok) return false;
  try {
    const trashId = await moveNoteToTrash(projectId, area, path);
    if (trashId === null) return false;
    invalidateNoteList(projectId, area);
    showTrashedToast(trashId, baseName(path));
    return true;
  } catch (e) {
    void reportFailure("ゴミ箱に入れられませんでした")(e);
    return false;
  }
}
