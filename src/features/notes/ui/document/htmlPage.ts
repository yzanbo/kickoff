// HTML のノートをページとして描くための補助（純粋な関数）
import type { NoteArea } from "@shared/notes/areas";
import { noteFileUrl } from "@/features/notes/ui/notePaths";

/**
 * HTML のノートの相対パス（CSS・画像）を読む先: ノートの入ったフォルダを指す、コアのファイルを返すルート
 * （GET /api/projects/:id/note/file/<フォルダ>/。AI に見せないノートは …/note/ai-hidden/file/<フォルダ>/）
 */
export function noteAssetBase(origin: string, projectId: number, area: NoteArea, folder: string): string {
  return noteFileUrl(origin, projectId, area, "file", folder ? `${folder}/` : "");
}

/**
 * HTML のノートのリンク（iframe が <base> で解決した URL）が指す、ノートのフォルダの中のパス（ノートのフォルダからの相対。階層ごとに戻す）。
 * root はノートのフォルダを指す URL（noteAssetBase(origin, projectId, area, "")）。? と # は除く。ノートのフォルダの外・形が壊れたもの・フォルダそのものは null
 */
export function noteLinkPath(url: string, root: string): string | null {
  if (!url.startsWith(root)) return null;
  const rest = url.slice(root.length).replace(/[?#].*$/, "").replace(/\/+$/, "");
  if (!rest) return null;
  try {
    const segments = rest.split("/").map(decodeURIComponent);
    return segments.some((s) => s === "" || s === "." || s === ".." || s.includes("/")) ? null : segments.join("/");
  } catch {
    return null;
  }
}

/** ページが読むかもしれないファイルの拡張子（ページ・CSS・スクリプト・画像・フォント） */
const PAGE_ASSET = /\.(html?|css|m?js|svg|png|jpe?g|gif|webp|avif|ico|bmp|woff2?|ttf|otf)$/i;

/** ノートのフォルダで変わったファイル（null は分からない）が、HTML のページが読むかもしれないものか（ほかの Markdown のノートの保存では読み直さない） */
export const pageMayRead = (path: string | null): boolean => path === null || PAGE_ASSET.test(path);
