// 見つからないノートの場所を、番号付きのフォルダ（NNNN_）の番号で探し直す（古い場所の書き方 — 名前を変える前・「タスク/」へ移す前 — が
// メモリー・ノート・チャットに残っていても開けるように）。コア（AI の open_note）と画面（ノートのリンク・開いたノート）で同じに決め、あるかは呼ぶ側が確かめる
import { parseTaskFolder, stripTaskMark, TASK_ROOT } from "./names";

/** パスの中の、番号付きのフォルダの位置（なければ -1）。最後の部分は拡張子があればファイルなので見ない（「2026_議事録.md」を 2026 番にしない） */
function numberedFolderAt(parts: readonly string[]): number {
  return parts.findIndex((part, i) => parseTaskFolder(part) !== null && (i < parts.length - 1 || !part.includes(".")));
}

/** パスに番号付きのフォルダがあれば、その番号（探し直す前に、コアが置き場を読み直すかを決める） */
export function numberedFolderOf(path: string): number | null {
  const parts = path.split("/");
  const at = numberedFolderAt(parts);
  return at < 0 ? null : (parseTaskFolder(parts[at])?.number ?? null);
}

/** 頭の印（【仕様済】など）を外した名前（取り込むと印が外れるので、比べるときは外して比べる） */
const bare = (name: string): string => stripTaskMark(name).name;

/**
 * フォルダと同じ名前のファイル（タスクの名前を変えると一緒に変わり、取り込むと頭の印が外れる）を、いまのフォルダの名前に読み替える。
 * 同じ名前のファイルでなければ null
 */
function sameNameFile(file: string, oldName: string, newName: string): string | null {
  const dot = file.lastIndexOf(".");
  const stem = dot > 0 ? file.slice(0, dot) : file;
  if (stem !== oldName && bare(stem) !== bare(oldName)) return null;
  return newName + (dot > 0 ? file.slice(dot) : "");
}

/**
 * 見つからないノートのパス（ノートのフォルダからの相対）に番号付きのフォルダがあれば、同じ番号のタスクのいまのフォルダの中の候補（先に当てる順。
 * 元のパスは入れない）。folderOf はタスクのいまのフォルダの名前（タスクがなければ null）。フォルダと同じ名前のファイルは、いまの名前のファイルを先に当てる
 */
export function relocatedTaskPaths(path: string, folderOf: (number: number) => string | null): string[] {
  const parts = path.split("/");
  const at = numberedFolderAt(parts);
  const old = at < 0 ? null : parseTaskFolder(parts[at]);
  const folder = old ? folderOf(old.number) : null;
  if (!old || folder === null) return [];
  const base = `${TASK_ROOT}/${folder}`;
  const rest = parts.slice(at + 1);
  const renamed = rest.length === 1 ? sameNameFile(rest[0], old.name, parseTaskFolder(folder)?.name ?? folder) : null;
  const candidates = rest.length === 0 ? [base] : [...(renamed ? [`${base}/${renamed}`] : []), `${base}/${rest.join("/")}`];
  return [...new Set(candidates)].filter((c) => c !== path);
}
