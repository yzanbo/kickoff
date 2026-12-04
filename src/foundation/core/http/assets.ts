// HTML のページ（ノート・ファイルのプレビュー）が相対パスで読むファイルと、画面がそのまま表示するファイルを返すルートの補助（Content-Type・パスの解き方・応答）
import path from "node:path";
import type { Context } from "hono";
import { Invalid } from "@/foundation/core/errors";
import { fileResponse } from "./fileReply";

/** ファイルの種類（拡張子 → Content-Type。ほかは application/octet-stream） */
const ASSET_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".bmp": "image/bmp",
  ".pdf": "application/pdf",
  // .m4v は中身が MP4 なので同じ種類にする（video/x-m4v は通じない所がある）
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".flac": "audio/flac",
  ".csv": "text/csv; charset=utf-8",
  ".tsv": "text/tab-separated-values; charset=utf-8",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".markdown": "text/plain; charset=utf-8",
};

/** ファイルの Content-Type（拡張子から。中身は見ない。知らなければ application/octet-stream） */
export function contentTypeOf(file: string): string {
  return ASSET_TYPES[path.posix.extname(file).toLowerCase()] ?? "application/octet-stream";
}

/** URL のパスを 1 段ずつ解く（解けなければ 400。段の中の / は許さない） */
export function decodeSegments(raw: string): string {
  try {
    const parts = raw.split("/").map(decodeURIComponent);
    if (parts.some((p) => p.includes("/"))) throw new Error();
    return parts.join("/");
  } catch {
    throw new Invalid("パスが正しくありません");
  }
}

/** ファイルの中身をそのまま返す（見出しは fileReply.ts。いつも取り直させる） */
export function assetResponse(c: Context, file: string, data: Buffer) {
  return fileResponse(c, { bytes: new Uint8Array(data), type: contentTypeOf(file) });
}
