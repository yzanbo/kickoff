import { baseName } from "@shared/foundation/path";
import { areaField, type NoteArea } from "@shared/notes/areas";
import type { NoteKind } from "@shared/notes/kinds";
import type { EditorState } from "@codemirror/state";
import { notesApi } from "@/features/notes/ui/api";
import type { ImageActions } from "./imageInput";
import { docText, tablesOf } from "./noteDoc";
import { escapeCellInput } from "./tableEdit";
import { cellAt, cellRange, tableAt } from "./tableModel";

/** 括弧は Markdown の行き先の区切りにもなる。ファイル名は常に 1 階層として扱う。 */
export function imageMarkup(path: string, kind: NoteKind): string {
  const name = encodeURIComponent(baseName(path)).replaceAll("(", "%28").replaceAll(")", "%29");
  return kind === "html" ? `<img src="./${name}" alt="">` : `![](./${name})`;
}

/** ソース表示でも、画像は 1 つのセルに収める。境界の | や区切り行も書き換えない。 */
export function imageChange(state: EditorState, range: { from: number; to: number }, paths: readonly string[], kind: NoteKind, inCell: boolean) {
  const table = kind === "markdown" && !inCell ? tableAt(tablesOf(state), range.from) : null;
  const text = table ? docText(state) : "";
  const cell = table && cellRange(text, table, cellAt(text, table, range.from));
  const clamp = (pos: number) => cell ? Math.max(cell.from, Math.min(pos, cell.to)) : pos;
  return {
    from: clamp(range.from),
    to: clamp(range.to),
    insert: paths.map((path) => imageMarkup(path, kind)).join(inCell || table ? " " : "\n"),
  };
}

export function noteImageActions(projectId: number, area: NoteArea, path: string, kind: NoteKind): ImageActions {
  return {
    async save(file) {
      // 実際に表示する Chromium で読めることを確かめ、壊れた参照を本文に残さない。
      try {
        const bitmap = await createImageBitmap(file);
        bitmap.close();
      } catch {
        throw new Error("画像のデータを読み込めません");
      }
      // 無名の画像は Blob として送り、コアで形式に合う拡張子と日時を付ける。
      const saved = await notesApi("POST /api/projects/:projectId/note/image", {
        params: { projectId },
        query: { path, ...areaField(area) },
        body: { file: file.name ? file : file.slice(0, file.size, file.type) },
      });
      return saved.path;
    },
    insert(view, range, content, inCell) {
      const { from, to, insert: text } = typeof content === "string"
        ? { ...range, insert: inCell ? escapeCellInput(content) : content }
        : imageChange(view.state, range, content, kind, inCell);
      const insert = view.state.toText(text);
      const selection = view.state.selection.main;
      const here = selection.from === range.from && selection.to === range.to;
      // 画像が複数でも取り消しは 1 回。保存中に移動したカーソルは引き戻さない。
      view.dispatch({
        changes: { from, to, insert },
        selection: here ? { anchor: from + insert.length } : undefined,
        scrollIntoView: here,
        userEvent: "input.paste",
      });
    },
  };
}
