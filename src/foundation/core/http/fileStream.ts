// ファイルを流して返すルートの補助（画面の <img>・<video>・<iframe> が src で直に読むもの）。大きさの上限なし・丸ごとメモリに載せない。
// 動画・音声のシークのため、Range の 1 つの範囲に 206 で答える
import fs from "node:fs/promises";
import type { Context } from "hono";
import { createStreamBody } from "@hono/node-server/utils/stream";
import { NotFound } from "@/foundation/core/errors";
import { contentTypeOf } from "./assets";

/** バイトの範囲（end も含む） */
export interface ByteRange {
  start: number;
  end: number;
}

/**
 * Range の見出しを解く。null = 指定なし・読めない・単位が bytes でない・範囲が 2 つ以上（全体を 200 で返す。読めない見出しは無視してよい決まりで、
 * 複数の範囲の応答 multipart/byteranges は作らない）。"unsatisfiable" = ファイルの外を指す（416）
 */
export function parseByteRange(header: string | undefined, size: number): ByteRange | "unsatisfiable" | null {
  const m = header ? /^bytes=(\d*)-(\d*)$/i.exec(header.trim()) : null;
  if (!m || (m[1] === "" && m[2] === "")) return null;
  if (m[1] === "") {
    // 末尾から N バイト（bytes=-N）。0 バイト・空のファイルは満たせない
    const length = Number(m[2]);
    return length === 0 || size === 0 ? "unsatisfiable" : { start: Math.max(size - length, 0), end: size - 1 };
  }
  const start = Number(m[1]);
  const last = m[2] === "" ? null : Number(m[2]);
  // 終わりが始まりより前の範囲は読めない見出し（無視して全体を返す）
  if (last !== null && last < start) return null;
  if (start >= size) return "unsatisfiable";
  return { start, end: last === null ? size - 1 : Math.min(last, size - 1) };
}

/** CSP を付けない種類（下の streamFileResponse） */
const PDF_TYPE = "application/pdf";

/**
 * ファイルを流して返す（name は種類を決める名前、path は外を指さないと確かめた実体）。いつも取り直させ、種類の推測をさせない。
 * CSP は fileReply.ts と同じ sandbox（ページとして開かれても何も動かない）。PDF だけ付けない: Chromium は sandbox の文書では PDF を描かず、
 * default-src 'none' などでも組み込みの PDF ビューアー（文書にプラグインとして埋め込む）を止めないか確かめられないため。
 * 種類は拡張子で決めて nosniff を付けるので、.pdf の名前の HTML が HTML として開かれることはない
 */
export async function streamFileResponse(c: Context, file: { name: string; path: string }): Promise<Response> {
  // 先に開いて大きさを測る（確かめたあとで消えた・入れ替わったファイルを、見出しを送ったあとの失敗にしない）
  const handle = await fs.open(file.path, "r").catch((e: unknown) => {
    if ((e as { code?: unknown }).code === "ENOENT") throw new NotFound(`ファイルが見つかりません: ${file.name}`);
    throw e;
  });
  let streaming = false;
  try {
    const { size } = await handle.stat();
    const type = contentTypeOf(file.name);
    const headers: Record<string, string> = {
      "Content-Type": type,
      "Accept-Ranges": "bytes",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-cache",
      ...(type === PDF_TYPE ? {} : { "Content-Security-Policy": "sandbox" }),
    };
    const range = parseByteRange(c.req.header("range"), size);
    if (range === "unsatisfiable") return c.body(null, 416, { ...headers, "Content-Range": `bytes */${size}` });
    const { start, end } = range ?? { start: 0, end: size - 1 };
    const length = size === 0 ? 0 : end - start + 1;
    const status = range ? 206 : 200;
    if (range) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    headers["Content-Length"] = String(length);
    // HEAD は中身を読まない（Hono は GET の応答の本文を捨てるだけなので、流し始めたファイルが閉じられずに残る）
    if (c.req.method === "HEAD" || length === 0) return c.body(null, status, headers);
    streaming = true;
    // 読み終わる・途中で切られる（シークで頼み直す）と、流れが閉じてファイルも閉じる（autoClose）
    return c.body(createStreamBody(handle.createReadStream({ start, end })), status, headers);
  } finally {
    if (!streaming) await handle.close();
  }
}
