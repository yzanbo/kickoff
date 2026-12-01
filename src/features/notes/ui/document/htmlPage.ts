// HTML のノートをページとして描くための補助（純粋な関数）
import type { NoteArea } from "@shared/notes/areas";

/**
 * HTML のノートの相対パス（CSS・画像）を読む先: ノートの入ったフォルダを指す、コアのファイルを返す口
 * （GET /api/projects/:id/note/file/<フォルダ>/。AI に見せないノートは …/note/ai-hidden/file/<フォルダ>/。相対パスは <base> のパスで解くので、置き場はクエリでなくパスに入れる。段ごとに URL の形にする）
 */
export function noteAssetBase(origin: string, projectId: number, area: NoteArea, folder: string): string {
  const encoded = folder ? `${folder.split("/").map(encodeURIComponent).join("/")}/` : "";
  return `${origin}/api/projects/${projectId}/note/${area === "ai_hidden" ? "ai-hidden/" : ""}file/${encoded}`;
}

/**
 * HTML のノートのリンク（iframe が <base> で解決した URL）が指す、ノートのフォルダの中のパス（ノートのフォルダからの相対。段ごとに戻す）。
 * root はノートのフォルダの口（noteAssetBase(origin, projectId, area, "")）。? と # は除く。ノートのフォルダの外・形が壊れたもの・フォルダそのものは null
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
