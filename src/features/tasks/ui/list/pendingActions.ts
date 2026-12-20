// 取り込み待ちの操作（確かめ・書きかけの確かめ・API・結果のお知らせ）。行のボタン・見出しの［まとめて取り込む］・右クリックで同じものを使う
import { taskFolderPath } from "@shared/tasks/names";
import type { PendingFolder, TaskImportResult } from "@shared/tasks/types";
import { alert, reportFailure } from "@/foundation/ui/kit/ask";
import { confirmLeaveNotesUnder, trashNote } from "@/features/notes/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { reloadTaskBoard } from "@/features/tasks/ui/stores";
import { importableOf, importNoticeOf } from "./pendingModel";
import { askTaskImport } from "./TaskImportDialog";

/**
 * 取り込む（同じ番号のタスクがあるものは除く）。confirm なら先に番号・名前・状態・つなぐチャットを確かめる。印を外すフォルダは名前が変わるので、
 * 中の開いているノートの書きかけを先に聞く。取り込めなかったもの・読めない控えを残した名前はお知らせで出す。結果を返す（やめた・失敗したら null）
 */
export async function importPendingFolders(projectId: number, list: readonly PendingFolder[], { confirm }: { confirm: boolean }): Promise<TaskImportResult | null> {
  const targets = importableOf(list);
  if (targets.length === 0) return null;
  if (confirm && !(await askTaskImport(targets, list.length - targets.length))) return null;
  for (const p of targets) if (p.mark !== null && !(await confirmLeaveNotesUnder(projectId, "notes", taskFolderPath(p.folder)))) return null;
  let result: TaskImportResult;
  try {
    result = await tasksApi("POST /api/projects/:projectId/task-imports", { params: { projectId }, body: { folders: targets.map((p) => p.folder) } });
  } catch (e) {
    void reportFailure("取り込めませんでした")(e);
    return null;
  }
  reloadTaskBoard(projectId);
  const notice = importNoticeOf(result);
  if (notice) void alert(notice.title, notice.message);
  return result;
}

/** 取り込み待ちのフォルダをゴミ箱に入れる（ノートと同じ確かめ。同じ番号のフォルダを片付けるときなど）。入れたら true */
export const trashPendingFolder = (projectId: number, folder: PendingFolder): Promise<boolean> => trashNote(projectId, "notes", taskFolderPath(folder.folder), true);
