import { baseName } from "@shared/foundation/path";
import { areaField, type NoteArea } from "@shared/notes/areas";
import type { NoteKind } from "@shared/notes/kinds";
import { notesApi } from "@/features/notes/ui/api";
import type { ImageActions } from "./imageInput";

/** 括弧は Markdown の行き先の区切りにもなる。ファイル名は常に 1 階層として扱う。 */
export function imageMarkup(path: string, kind: NoteKind): string {
  const name = encodeURIComponent(baseName(path)).replaceAll("(", "%28").replaceAll(")", "%29");
  return kind === "html" ? `<img src="./${name}" alt="">` : `![](./${name})`;
}

export function noteImageActions(projectId: number, area: NoteArea, path: string, kind: NoteKind): ImageActions {
  return {
    async save(file) {
      // 無名の画像は Blob として送り、コアで形式に合う拡張子と日時を付ける。
      const saved = await notesApi("POST /api/projects/:projectId/note/image", {
        params: { projectId },
        query: { path, ...areaField(area) },
        body: { file: file.name ? file : file.slice(0, file.size, file.type) },
      });
      return saved.path;
    },
    insert(view, { from, to }, content) {
      const text = typeof content === "string" ? content : content.map((file) => imageMarkup(file, kind)).join("\n");
      const insert = view.state.toText(text);
      const selection = view.state.selection.main;
      const here = selection.from === from && selection.to === to;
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
