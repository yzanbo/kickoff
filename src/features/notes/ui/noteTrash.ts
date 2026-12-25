// ノートをゴミ箱に入れる手順（ノートのタブの操作と、ほかの機能の一覧から入れるときで同じもの）
import { pinnedIncludedNote } from "@shared/chat/family";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { areaField, type NoteArea } from "@shared/notes/areas";
import { confirm, reportFailure, type ConfirmOptions } from "@/foundation/ui/kit/ask";
import { confirmUnlessSkipped } from "@/foundation/ui/kit/confirmUnlessSkipped";
import { pathTitle } from "@/foundation/ui/pathNames";
import { mapTabs } from "@/features/panel/ui";
import { noteChatsOf, pinnedCountOf } from "@/features/chat/ui";
import { isCommonProjectId } from "@/features/projects/ui";
import { showTrashedToast } from "@/features/trash/ui";
import { notesApi } from "./api";
import { confirmLeaveNotesUnder } from "./noteLeave";
import { trashedNoteTab } from "./notePanel";
import { storage } from "./storage";
import { invalidateNoteList } from "./store";
import { noteAddonImpl } from "./noteAddons";
import { companionTrashPlan } from "./noteTrashModel";

/** ゴミ箱に入れる前の確かめの、戻せる期間と場所（共通のノートはプロジェクトの「ゴミ箱」の画面がないので、欄の「…」から開く。AI に見せないノートは AI に渡さない別の置き場に入る） */
export function trashNotice(projectId: number, area: NoteArea): string {
  const where = isCommonProjectId(projectId) ? "共通のノートの欄の「…」の「ゴミ箱を開く」" : "プロジェクトの「ゴミ箱」";
  const hidden = area === "ai_hidden" ? "（AI に読ませない置き場）" : "";
  return `Kickoff のゴミ箱${hidden}に ${TRASH_KEEP_DAYS} 日入り、その間は${where}から戻せます。`;
}

/** ノートと一緒にゴミ箱に入るチャットの文（ノートのチャットがなければ空。固定は、ノートを戻せば一緒に戻る） */
export async function noteChatsNotice(projectId: number, area: NoteArea, paths: readonly string[]): Promise<string> {
  if (area !== "notes") return "";
  const found = await Promise.all(paths.map((path) => noteChatsOf(projectId, path)));
  const chats = [...new Map(found.flat().map((c) => [c.id, c])).values()];
  return chats.length === 0 ? "" : `ノートのチャット ${chats.length} 件も一緒に入ります。${pinnedIncludedNote(await pinnedCountOf(chats), false)}`;
}

/**
 * ゴミ箱に入れる前の確かめ（やめたら false）。「次からは確かめずにゴミ箱に入れる」で切れる（notes:confirm-trash。ゴミ箱から戻せ、「元に戻す」の知らせも出るため）。
 * 1 件とまとめて、ほかの機能の一覧からの、どれでも同じ設定を使う
 */
export const confirmTrash = (options: ConfirmOptions) =>
  confirmUnlessSkipped(storage.settings.confirmTrash, { ...options, confirmLabel: "ゴミ箱に入れる", danger: true }, { label: "次からは確かめずにゴミ箱に入れる", backIn: "ノート" });

/** ゴミ箱に入れるものと組のファイル（会議の録音の音声）を調べる（組のノートといっしょに入るファイルは除き、ファイルだけを入れるなら確かめに添える文を返す） */
export async function planCompanionTrash<T extends { path: string; dir: boolean }>(projectId: number, area: NoteArea, targets: readonly T[]) {
  const files = targets.filter((t) => !t.dir);
  const pairs = await Promise.all(files.map(async (t) => [t.path, await noteAddonImpl().companionOf({ projectId, area, path: t.path })] as const));
  return companionTrashPlan(targets, new Map(pairs));
}

/** 確かめ（やめたら false）。組の音声だけを入れるときは、確かめを省く設定でも聞く（ノートの時刻から再生できなくなり、気づきにくいため） */
export async function confirmTrashWith(options: ConfirmOptions, warning: string | null): Promise<boolean> {
  if (warning === null) return confirmTrash(options);
  return (await confirm({ ...options, message: `${warning}${options.message ?? ""}`, confirmLabel: "ゴミ箱に入れる", danger: true })) !== null;
}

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
  const { warning } = await planCompanionTrash(projectId, area, [{ path, dir }]);
  const title = dir ? `フォルダ「${pathTitle(path, area)}」をゴミ箱に入れますか？` : `「${pathTitle(path, area)}」をゴミ箱に入れますか？`;
  const ok = await confirmTrashWith({ title, message: `${dir ? contents : ""}${await noteChatsNotice(projectId, area, [path])}${trashNotice(projectId, area)}` }, warning);
  if (!ok) return false;
  try {
    const trashId = await moveNoteToTrash(projectId, area, path);
    if (trashId === null) return false;
    invalidateNoteList(projectId, area);
    showTrashedToast(trashId, pathTitle(path, area));
    return true;
  } catch (e) {
    void reportFailure("ゴミ箱に入れられませんでした")(e);
    return false;
  }
}
