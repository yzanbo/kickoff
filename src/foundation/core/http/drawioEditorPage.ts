// draw.io の編集画面の枠のページと、同梱したファイルの配信（認証の外。中身は公開された draw.io の部品だけで、秘密は何も持たない）。
// ページは CSP の見出しで外へ通信させず（@shared/foundation/drawioEditor.ts）、ファイルは決まった種類だけを、置き場の中からだけ返す。
// リダイレクトは返さない（CSP のパスの決まりは、リダイレクトの先では外れるため）
import fs from "node:fs/promises";
import path from "node:path";
import type { Context, Hono } from "hono";
import { DRAWIO_EDITOR_BASE, DRAWIO_EDITOR_HTML, DRAWIO_EDITOR_SCRIPT, drawioEditorCsp } from "@shared/foundation/drawioEditor";
import { inlineScriptHash } from "./framePage";
import { IMMUTABLE_CACHE } from "./rendererCache";

/** 配るファイルの種類（拡張子 → Content-Type）。ここにない種類（HTML など）は配らない */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".gif": "image/gif",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

const SCRIPT_HASH = inlineScriptHash(DRAWIO_EDITOR_SCRIPT);

/**
 * 置き場（dir）の中のファイルのパス（頼みのパスの DRAWIO_EDITOR_BASE より後ろ）。外を指すもの・隠しファイル・配らない種類は null。
 * パスの区切りは「/」だけ（「\」・空の段・「.」で始まる段は断る）
 */
export function drawioAssetPath(dir: string, rest: string): string | null {
  let rel: string;
  try {
    rel = decodeURIComponent(rest);
  } catch {
    return null;
  }
  const parts = rel.split("/");
  if (rel.includes("\\") || rel.includes("\0") || parts.some((p) => p === "" || p.startsWith("."))) return null;
  if (!Object.hasOwn(CONTENT_TYPES, path.extname(rel).toLowerCase())) return null;
  const file = path.resolve(dir, ...parts);
  return file.startsWith(`${path.resolve(dir)}${path.sep}`) ? file : null;
}

/** 枠のページ（CSP は頼みの出どころで作る: 開発版は Vite が Host を変えずに回すので、画面と同じ Vite の出どころになる。覚えない） */
function editorPage(c: Context): Response {
  c.header("Content-Security-Policy", drawioEditorCsp(SCRIPT_HASH, new URL(c.req.url).origin));
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  return c.html(DRAWIO_EDITOR_HTML);
}

/**
 * 同梱したファイル。場所に版が入るので、1 年・変わらないとしてキャッシュさせる。枠の出どころは不透明（"null"）なので、言葉の束の XHR が読めるよう
 * Access-Control-Allow-Origin: * を付ける（中身は公開された部品だけ）。ページとして開かれても何も動かないよう sandbox の CSP も付ける
 */
async function editorAsset(c: Context, dir: string | null): Promise<Response> {
  const file = dir === null ? null : drawioAssetPath(dir, c.req.path.slice(DRAWIO_EDITOR_BASE.length));
  if (file === null) return c.notFound();
  const bytes = await fs.readFile(file).catch(() => null);
  if (bytes === null) return c.notFound();
  return c.body(new Uint8Array(bytes), 200, {
    "Content-Type": CONTENT_TYPES[path.extname(file).toLowerCase()],
    "Content-Security-Policy": "sandbox",
    "X-Content-Type-Options": "nosniff",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": IMMUTABLE_CACHE,
  });
}

/** draw.io の編集画面のページと部品のルートを足す（dir は同梱した webapp の置き場。null なら部品はどれも 404） */
export function mountDrawioEditor(app: Hono, dir: string | null): void {
  app.get(DRAWIO_EDITOR_BASE, editorPage);
  app.get(`${DRAWIO_EDITOR_BASE}*`, (c) => editorAsset(c, dir));
}
