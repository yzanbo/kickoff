// ノートのフォルダのファイルの種類（どの部品で表示するか）。拡張子で決める（中身は見ない）。コアと画面で同じ結果にする。
// 編集の部品の種類（Markdown / HTML）は kinds.ts の noteKindOf
import { DRAWIO_EXTENSIONS } from "@shared/foundation/drawioEditor";
import { extensionOf } from "@shared/foundation/path";

/** ノート本文で読み込むファイルと添付画像の上限（バイト） */
export const MAX_NOTE_ASSET_BYTES = 50 * 1024 * 1024;

/**
 * 表示の種類。markdown・html = ノート / csv = 表（.csv・.tsv）/ drawio = draw.io の図（.drawio・.dio。中身は XML の文字）/
 * image・pdf・video・audio = Chromium がそのまま出せるもの /
 * docx・xlsx・pptx = Office（欄の中に出す）/ quicklook = 欄の中に出せず macOS のクイックルックで見るもの /
 * text = それ以外（知らない拡張子も。画面が文字として読んでみて、バイナリなら「表示できない」にする）
 */
const NOTE_FILE_KINDS = ["markdown", "html", "csv", "drawio", "image", "pdf", "video", "audio", "docx", "xlsx", "pptx", "quicklook", "text"] as const;
export type NoteFileKind = (typeof NOTE_FILE_KINDS)[number];

/** 種類ごとの拡張子（小文字・「.」なし）。text はここにないものすべて */
const KIND_EXTENSIONS: Record<Exclude<NoteFileKind, "text">, readonly string[]> = {
  markdown: ["md", "markdown"],
  html: ["html", "htm"],
  csv: ["csv", "tsv"],
  drawio: DRAWIO_EXTENSIONS,
  image: ["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp", "ico", "svg"],
  pdf: ["pdf"],
  video: ["mp4", "m4v", "mov", "webm"],
  audio: ["mp3", "m4a", "aac", "wav", "ogg", "oga", "flac"],
  docx: ["docx"],
  xlsx: ["xlsx"],
  pptx: ["pptx"],
  // xlsm はマクロ入りの Excel。中で読み書きするとマクロを壊すので、表示もクイックルックに任せる
  quicklook: ["pages", "numbers", "key", "doc", "xls", "ppt", "rtf", "odt", "ods", "odp", "xlsm"],
};

const KIND_BY_EXTENSION = new Map<string, NoteFileKind>(
  NOTE_FILE_KINDS.flatMap((kind) => (kind === "text" ? [] : KIND_EXTENSIONS[kind].map((ext) => [ext, kind] as const))),
);

/** パスの表示の種類（大文字・小文字は問わない） */
export function noteFileKindOf(path: string): NoteFileKind {
  const ext = extensionOf(path);
  return (ext === null ? undefined : KIND_BY_EXTENSION.get(ext)) ?? "text";
}

/**
 * 文字のまま読み書きする種類（ノート・CSV・draw.io の図・文字のファイル）と、チャットに足す写しの MIME。
 * ほかは中身をそのまま表示するだけで、チャットに写しを足さない（コアの写しを作る関数と画面の項目が同じ表を見る）
 */
const TEXT_KIND_MIMES: Partial<Record<NoteFileKind, string>> = { markdown: "text/markdown", html: "text/html", csv: "text/csv", drawio: "text/xml", text: "text/plain" };

/** 文字のまま読み書きする種類か（チャットに足す写し・ノートのチャットの AI への説明と入力欄の案内を分ける） */
export function isTextNoteKind(kind: NoteFileKind): boolean {
  return textNoteMimeOf(kind) !== null;
}

/** チャットに足す写しの MIME（文字のまま読み書きする種類だけ。null = 写しを足せない種類） */
export function textNoteMimeOf(kind: NoteFileKind): string | null {
  return TEXT_KIND_MIMES[kind] ?? null;
}

/** 隠しファイルか（パスのどれかの階層が「.」で始まる。一覧では切り替えたときだけ出し、見るだけにする） */
export function isHiddenNotePath(path: string): boolean {
  return path.split("/").some((part) => part.startsWith("."));
}
