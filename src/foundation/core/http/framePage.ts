// 閉じた枠（sandbox="allow-scripts" の iframe）に入れるページの応答（認証の外。中身は画面が postMessage で渡すので、秘密は何も持たない）。
// 画面の CSP を引き継がないよう別のページにし、枠だけの CSP を見出しで付ける
import { createHash } from "node:crypto";
import type { Context } from "hono";
import { MERMAID_FRAME_HTML, MERMAID_FRAME_SCRIPT, mermaidFrameCsp } from "@shared/foundation/mermaidFrame";

/** 枠のページを返すルート（CSP の見出し・覚えない・中身の種類を推測させない。頼みで変わる CSP は関数で渡す） */
export function framePage(csp: string | ((c: Context) => string), html: string): (c: Context) => Response {
  return (c) => {
    c.header("Content-Security-Policy", typeof csp === "string" ? csp : csp(c));
    c.header("Cache-Control", "no-store");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "no-referrer");
    return c.html(html);
  };
}

/** ページに書いたままのスクリプトを CSP で許すハッシュ（文字の SHA-256 の base64。'sha256-…' の中身） */
export const inlineScriptHash = (script: string): string => createHash("sha256").update(script, "utf8").digest("base64");

/** Mermaid の図を描く枠のページ（中のスクリプトだけを、その文字の SHA-256 で許す。@shared/foundation/mermaidFrame.ts） */
export const mermaidFramePage = framePage(mermaidFrameCsp(inlineScriptHash(MERMAID_FRAME_SCRIPT)), MERMAID_FRAME_HTML);

