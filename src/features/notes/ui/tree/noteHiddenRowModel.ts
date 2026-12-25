// 持ち主の見出しの中の「AI に見せないノート」の行の計算（件数のバッジ・探している間に開くか・移す先。純粋）
import type { PathNaming } from "@shared/foundation/pathNames";
import type { NoteEntry } from "@shared/notes/types";
import { NOTE_AREA_LABELS } from "@shared/notes/areas";
import { isHiddenNotePath } from "@shared/notes/fileKinds";
import { filterNotes } from "@/features/notes/ui/notePaths";
import type { NoteMoveTarget } from "./NoteListMenu";

/**
 * 行の件数のバッジ: 探していなければ中のノート（ファイル。フォルダの中も数え、フォルダそのものと「.」で始まる隠しファイルは数えない。
 * 隠しファイルを出しているときも同じ数にする）、探していれば名前の当てはまる数。一覧がまだ届いていなければ null（0 と見分ける）
 */
export function hiddenRowCount(entries: readonly NoteEntry[] | undefined, query: string, naming: PathNaming): number | null {
  if (!entries) return null;
  const files = query.trim() ? filterNotes(entries, query, naming, "ai_hidden") : entries.filter((e) => !e.dir);
  return files.filter((e) => !isHiddenNotePath(e.path)).length;
}

/** 探している間に行を開いて見せるか（当てはまるノートがあるときだけ。当てはまらなければ閉じたまま件数 0 を見せる） */
export const hiddenRowForcedOpen = (query: string, count: number | null): boolean => query.trim() !== "" && (count ?? 0) > 0;

/**
 * 持ち主のふつうのノートからの「AI に見せないノートへ移す」の行き先（ツールパネルと全ノートの画面で同じ文）。
 * disabled: フォルダが重なって使えない間も、いつもの項目が消えて戸惑わないよう押せない形で残す（理由は行の ⚠ を押すと出る）
 */
export const hiddenMoveTarget = (projectId: number, disabled = false): NoteMoveTarget => ({
  projectId,
  area: "ai_hidden",
  name: NOTE_AREA_LABELS.ai_hidden,
  label: `${NOTE_AREA_LABELS.ai_hidden}へ移す`,
  ...(disabled ? { disabled: true } : {}),
});
