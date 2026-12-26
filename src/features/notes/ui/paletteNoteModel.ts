// ⌘K のノートの行の計算（純粋。描く印・押したときの開き方は paletteSource.tsx）。
// AI に見せないノートも人の画面では探せるよう並べ、右の薄い文の頭に「AI に見せないノート」の印を付ける。行の key と開く置き場（area）で、
// 同じパスのふつうのノートと取り違えない
import { baseName } from "@shared/foundation/path";
import { searchablePath, shownPath, type PathNaming } from "@shared/foundation/pathNames";
import { NOTE_AREA_LABELS, type NoteArea } from "@shared/notes/areas";
import { noteExtensionOf } from "@shared/notes/kinds";
import type { NoteEntry, NoteSearchHit } from "@shared/notes/types";
import { parentOf } from "./notePaths";

/** ⌘K のノートの行 1 つ（label はノートの名前・ノートの中の文、text は絞り込みの文） */
export interface PaletteNoteRow {
  key: string;
  label: string;
  text: string;
  hint: string;
  projectId: number;
  area: NoteArea;
  path: string;
  /** ノートの中の文で見つかった行（押すとその行へ移る） */
  line?: number;
}

/** プロジェクトと置き場のノートの一覧 */
export interface PaletteNoteList {
  projectId: number;
  area: NoteArea;
  entries: readonly NoteEntry[];
}

/** 右の薄い文（AI に見せないノートは頭に印） */
const hintOf = (area: NoteArea, parts: readonly string[]) => (area === "ai_hidden" ? [NOTE_AREA_LABELS.ai_hidden, ...parts] : parts).join(" · ");

/** 行の key（置き場ごとに分ける。ふつうのノートは前からの key のまま） */
const keyOf = (head: string, area: NoteArea, rest: string) => (area === "notes" ? `${head}-${rest}` : `${head}-${area}-${rest}`);

/** 一覧のノートの行（フォルダ・画像などノートでないファイルは除く。並びは一覧の順。ownerOf はプロジェクトの名前（共通は「共通のノート」）） */
export function paletteNoteRows(lists: readonly PaletteNoteList[], ownerOf: (projectId: number) => string, naming: PathNaming): PaletteNoteRow[] {
  return lists.flatMap(({ projectId, area, entries }) =>
    entries.flatMap((e) => {
      if (e.dir || !noteExtensionOf(e.path)) return [];
      const folder = parentOf(e.path);
      const owner = ownerOf(projectId);
      return [{ key: keyOf("note", area, `${projectId}-${e.path}`), label: naming.title(e.path, area) ?? baseName(e.path), text: searchablePath(e.path, naming, area), hint: hintOf(area, folder ? [shownPath(folder, naming, area), owner] : [owner]), projectId, area, path: e.path }];
    }),
  );
}

/** ノートの中の文で見つかった 1 行（label・text は行の文） */
export function noteHitRow(hit: NoteSearchHit, owner: string, naming: PathNaming): PaletteNoteRow {
  return {
    key: keyOf("mt", hit.area, `${hit.project_id}-${hit.path}-${hit.line}`),
    label: hit.text,
    text: hit.text,
    hint: hintOf(hit.area, [`${naming.title(hit.path, hit.area) ?? baseName(hit.path)}:${hit.line}`, owner]),
    projectId: hit.project_id,
    area: hit.area,
    path: hit.path,
    line: hit.line,
  };
}
