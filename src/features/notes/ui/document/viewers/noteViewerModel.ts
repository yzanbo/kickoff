// 開いたファイルをどの部品で描くかと、そのまま表示するファイルの URL（純粋な関数）
import { isHiddenNotePath, noteFileKindOf, type NoteFileKind } from "@shared/notes/fileKinds";
import type { NoteArea } from "@shared/notes/areas";
import type { NoteEntry } from "@shared/notes/types";
import { noteFileUrl } from "@/features/notes/ui/notePaths";

/**
 * 開いたファイルを描く部品。編集の部品（NoteView の NoteDocumentView）で開くもの: document = Markdown・HTML のノート（表示の切り替えあり）/
 * text = 文字のファイル（いつも元の文字のまま）/ csv = CSV・TSV（表 / 元の文字）/ drawio = draw.io の図（図 / 元の文字）。
 * 文字として読めなければ枠（NoteFileView）の中の案内にする。
 * そのまま表示する部品（NoteFileView。見るだけ）: image・pdf・video・audio / docx・pptx = Office / quicklook = 中に出さずクイックルックの案内。
 * xlsx = Excel のシートの表（NoteXlsxView。簡単な書き換え）
 */
const NOTE_VIEWERS = ["document", "text", "csv", "drawio", "image", "pdf", "video", "audio", "docx", "pptx", "xlsx", "quicklook"] as const;
type NoteViewer = (typeof NOTE_VIEWERS)[number];

/** 編集の部品で開くもの */
const TEXT_VIEWERS = ["document", "text", "csv", "drawio"] as const;
export type NoteTextViewer = (typeof TEXT_VIEWERS)[number];

/** そのまま表示する部品 */
export type NoteRawViewer = Exclude<NoteViewer, NoteTextViewer>;

/** 枠（NoteFileView）の中身: そのまま表示する部品か、文字として読めなかったときの案内（binary = 文字のファイルでない / tooLarge = 大きすぎる） */
export type NoteFrameContent = NoteRawViewer | "binary" | "tooLarge";

/** 編集の部品で開くか */
export const isTextViewer = (viewer: NoteViewer): viewer is NoteTextViewer => (TEXT_VIEWERS as readonly NoteViewer[]).includes(viewer);

/** 表示の種類ごとの部品 */
const VIEWER_BY_KIND: Record<NoteFileKind, NoteViewer> = {
  markdown: "document",
  html: "document",
  text: "text",
  csv: "csv",
  drawio: "drawio",
  docx: "docx",
  xlsx: "xlsx",
  pptx: "pptx",
  quicklook: "quicklook",
  image: "image",
  pdf: "pdf",
  video: "video",
  audio: "audio",
};

/** パスのファイルを描く部品 */
export const noteViewerOf = (path: string): NoteViewer => VIEWER_BY_KIND[noteFileKindOf(path)];

/** クイックルックで見る部品（見出しにいつも「クイックルックで見る」を置く。Office は中の表示が崩れたとき用） */
const QUICK_LOOK_VIEWERS: ReadonlySet<NoteFrameContent> = new Set<NoteFrameContent>(["docx", "pptx", "xlsx", "quicklook"]);

/** 見出しに「クイックルックで見る」を置くか */
export const offersQuickLook = (viewer: NoteFrameContent): boolean => QUICK_LOOK_VIEWERS.has(viewer);

/**
 * 開いたファイルに AI に渡す操作（ノートのチャット・チャットに足す・引用・選んだ文で新しいチャット）を出すか。どの種類のファイルにも出し、
 * AI に見せないノート（AI に中身を読ませない）と隠しファイル（見るだけで、名前の変更・移動にチャットが付いていけない。コアも断る）には出さない
 */
export const noteSharesWithAi = (area: NoteArea, path: string): boolean => area !== "ai_hidden" && !isHiddenNotePath(path);

/**
 * 一覧から見た、開いたファイルの版（最後に変えた時刻）。一覧は外の変更の知らせ・ウィンドウに戻ったときに取り直すので、変わったときだけ版が変わる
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
