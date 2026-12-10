// 見つからないノートの探し直しの計算（候補は tasks の noteTaskSources が出し、あるかはノートの一覧で確かめる）
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import type { NoteEntry } from "@shared/notes/types";

/** 見つからないノートの候補のうち、一覧にある最初のもの（file: ファイルだけ。一覧がまだ・なければ null） */
export function existingCandidate(candidates: readonly string[], entries: readonly NoteEntry[] | undefined, file: boolean): NoteEntry | null {
  for (const candidate of candidates) {
    const entry = entries?.find((e) => e.path === candidate);
    if (entry && (!file || !entry.dir)) return entry;
  }
  return null;
}

/**
 * 開いたノートが一覧になく（外で名前を変えた・動かした）、同じ番号のタスクのいまのフォルダにあれば、そのパス（付け替える先）。
 * 一覧を読み終えるまで・一覧にある・「.」で始まる名前（一覧に出ない）なら null
 */
export function relocatedNotePath(path: string, entries: readonly NoteEntry[] | undefined, relocate: (path: string) => readonly string[]): string | null {
  if (!entries || isHiddenNotePath(path) || entries.some((e) => e.path === path)) return null;
  return existingCandidate(relocate(path), entries, true)?.path ?? null;
}
