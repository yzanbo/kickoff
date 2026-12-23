// ノートの一覧の行の印（会議の録音中など。登録先 noteAddons の useRowMarks）を、どの行に出すか（純粋）
import { NOTE_ROW_MARKS, type NoteRowMark } from "@/features/notes/ui/noteAddons";

/** ノートの行が見えなければ、見えている行のうちいちばん近い親（= 根から見て初めに閉じているフォルダ） */
function shownRowOf(path: string, isOpen: (folder: string) => boolean): string {
  for (let at = path.indexOf("/"); at >= 0; at = path.indexOf("/", at + 1)) {
    const folder = path.slice(0, at);
    if (!isOpen(folder)) return folder;
  }
  return path;
}

/** 印を出す行（行のパス → 印）。同じ行に重なったら NOTE_ROW_MARKS で前のもの */
export function rowMarksOf(marks: readonly NoteRowMark[], isOpen: (folder: string) => boolean): ReadonlyMap<string, NoteRowMark> {
  const rows = new Map<string, NoteRowMark>();
  for (const mark of marks) {
    const row = shownRowOf(mark.path, isOpen);
    const held = rows.get(row);
    if (!held || NOTE_ROW_MARKS.indexOf(mark.kind) < NOTE_ROW_MARKS.indexOf(held.kind)) rows.set(row, mark);
  }
  return rows;
}
