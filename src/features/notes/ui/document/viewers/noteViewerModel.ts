// 開いたファイルをどの部品で描くかと、そのまま表示するファイルの URL（純粋な関数）
import { noteFileKindOf, type NoteFileKind } from "@shared/notes/fileKinds";
import type { NoteArea } from "@shared/notes/areas";
import type { NoteEntry } from "@shared/notes/types";
import { noteFileUrl } from "@/features/notes/ui/notePaths";

/**
 * 開いたファイルを描く部品。document = 編集の部品（NoteView。Markdown・HTML のノートと、文字として読んでみるもの）/
 * image・pdf・video・audio = そのまま表示する部品（NoteFileView。見るだけ）
 */
const NOTE_VIEWERS = ["document", "image", "pdf", "video", "audio"] as const;
type NoteViewer = (typeof NOTE_VIEWERS)[number];

/** そのまま表示する部品 */
export type NoteRawViewer = Exclude<NoteViewer, "document">;

/**
 * 表示の種類ごとの部品。text・csv・docx・xlsx・pptx・quicklook の部品はまだないので、編集の部品で文字として読んでみる
 * （読めなければ「表示できない」と Finder で表示）。部品を作ったらここを替える
 */
const VIEWER_BY_KIND: Record<NoteFileKind, NoteViewer> = {
  markdown: "document",
  html: "document",
  text: "document",
  csv: "document",
  docx: "document",
  xlsx: "document",
  pptx: "document",
  quicklook: "document",
  image: "image",
  pdf: "pdf",
  video: "video",
  audio: "audio",
};

/** パスのファイルを描く部品 */
export const noteViewerOf = (path: string): NoteViewer => VIEWER_BY_KIND[noteFileKindOf(path)];

/**
 * 一覧から見た、開いたファイルの版（最後に変えた時刻）。一覧は外の変更の知らせ・窓に戻ったときに取り直すので、変わったときだけ版が変わる
 * （知らせは重なって届き、どれが変わったか分からない知らせ（path が null）もあるので、知らせのたびに読み直さない）。
 * missing = 読み終えた一覧にない（消された・動かされた）。読み終えるまでは版 null で、ないとはみなさない
 */
export function noteFileVersion(entries: readonly NoteEntry[] | undefined, path: string): { version: string | null; missing: boolean } {
  const entry = entries?.find((e) => !e.dir && e.path === path);
  return { version: entry?.modified_at ?? null, missing: entries !== undefined && !entry };
}

/**
 * ファイルをそのまま読む URL（コアの …/note/raw/<パス>。AI に見せないノートは …/note/ai-hidden/raw/<パス>）。
 * 版をクエリに付け、変わったら別の URL にして読み直させる（コアはクエリを見ない。応答は no-cache でも、同じ src のままでは要素が読み直さないため）
 */
export function noteRawUrl(origin: string, projectId: number, area: NoteArea, path: string, version: string | null): string {
  const url = noteFileUrl(origin, projectId, area, "raw", path);
  return version === null ? url : `${url}?v=${encodeURIComponent(version)}`;
}
