// 持ち主の見出しの中の「AI に見せないノート」の行の計算（件数のバッジ・探している間に開くか。純粋）
import type { NoteEntry } from "@shared/notes/types";
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import { filterNotes } from "@/features/notes/ui/notePaths";

/**
 * 行の件数のバッジ: 探していなければ中のノート（ファイル。フォルダの中も数え、フォルダそのものと「.」で始まる隠しファイルは数えない。
 * 隠しファイルを出しているときも同じ数にする）、探していれば名前の当てはまる数。一覧がまだ届いていなければ null（0 と見分ける）
 */
export function hiddenRowCount(entries: readonly NoteEntry[] | undefined, query: string): number | null {
  if (!entries) return null;
  if (query.trim()) return filterNotes(entries, query).filter((e) => !isHiddenNotePath(e.path)).length;
  return entries.filter((e) => !e.dir && !isHiddenNotePath(e.path)).length;
}

/** 探している間に行を開いて見せるか（当てはまるノートがあるときだけ。当てはまらなければ閉じたまま件数 0 を見せる） */
export const hiddenRowForcedOpen = (query: string, count: number | null): boolean => query.trim() !== "" && (count ?? 0) > 0;
