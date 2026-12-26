// ノートの文の中のリンク（Markdown のリンクと画像・HTML の href と src・file:// の住所）の行き先を、引っ越したあとの場所にする。
// いまの場所から開けるリンクは変えない（もう直した文に当て直しても変わらない）。直した先が実物に当たらなければ、書いてあるまま残す
import path from "node:path";
import { movedTextPaths, type AreaBefore, type OldPaths } from "@shared/folderMove/textPaths";

/** 文の書かれたファイル（引っ越す前といまの、絶対パス） */
export interface TextFile {
  kind: "markdown" | "html";
  from: string;
  to: string;
}

export interface TextPlaces {
  /** 絶対パスに、いま実物があるか */
  exists(target: string): boolean;
  /** 引っ越す前の絶対パスの、いまの場所の候補（先に当てる順。動いていないものは、同じパスを入れる） */
  movedTo(target: string): string[];
  /** 相対のパスを引く置き場 */
  own: readonly OldPaths[];
  areaBefore: AreaBefore;
}

const decoded = (part: string): string | null => {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
};

/** 行き先のパスを、元の書き方に合わせて書く（同じ名前の部分は元の文字のまま使い、変わった部分だけを書き足す） */
function written(target: string, raw: string, plain: boolean): string {
  const before = new Map(raw.split("/").map((part) => [decoded(part)?.normalize("NFC"), part]));
  const encodesAll = /%[89A-F][0-9A-F]/i.test(raw);
  const encode = (part: string): string => {
    if (plain) return part;
    // 文字を残す書き方でも、住所として読めなくなる記号と空白は符号化する
    return encodesAll ? encodeURIComponent(part) : part.replace(/[\s%#?()<>"'&]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
  };
  return target
    .split("/")
    .map((part) => before.get(part.normalize("NFC")) ?? encode(part))
    .join("/");
}

/** リンクの行き先 1 つ（raw は書いてあるまま。plain = 符号化しない書き方 <…>）。変えないなら null */
function movedLink(raw: string, file: TextFile, places: TextPlaces, plain: boolean): string | null {
  const cut = /[?#]/.exec(raw)?.index ?? raw.length;
  const [address, tail] = [raw.slice(0, cut), raw.slice(cut)];
  const scheme = /^file:\/\//i.exec(address)?.[0] ?? "";
  const body = address.slice(scheme.length);
  if (!body || (!scheme && (/^[a-z][a-z0-9+.-]*:/i.test(body) || body.startsWith("//")))) return null;
  const readable = plain ? body : decoded(body);
  if (readable === null) return null;
  const absolute = readable.startsWith("/");
  if (scheme && !absolute) return null;
  if (places.exists(absolute ? readable : path.resolve(path.dirname(file.to), readable))) return null;
  const to = places.movedTo(absolute ? path.normalize(readable) : path.resolve(path.dirname(file.from), readable)).find(places.exists);
  if (to === undefined) return null;
  const slash = readable.endsWith("/") ? "/" : "";
  const next = absolute ? to : path.relative(path.dirname(file.to), to) || ".";
  return scheme + written(next.split(path.sep).join("/") + slash, body, plain) + tail;
}

/** Markdown のリンク・画像の行き先（<…> で囲んだものと、囲まないもの）と、行き先だけの行（[名前]: 行き先。脚注の [^名前]: は、後ろが文なので除く） */
const MARKDOWN_LINKS = /(\]\(\s*|^[ \t]*\[(?!\^)[^\]\n]+\]:[ \t]*)(?:<([^<>\n]+)>|((?:[^\s()<>]|\([^\s()<>]*\))+))/gm;
const AUTO_LINKS = /<(file:\/\/[^<>\s]+)>/gi;
const HTML_LINKS = /(\s(?:href|src)\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi;

const unescapeHtml = (text: string): string => text.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&amp;", "&");
const escapeHtml = (text: string): string => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");

function movedLinks(text: string, file: TextFile, places: TextPlaces): string {
  const html = text.replace(HTML_LINKS, (whole, head: string, double?: string, single?: string) => {
    const next = movedLink(unescapeHtml(double ?? single ?? ""), file, places, false);
    const quote = double === undefined ? "'" : '"';
    return next === null ? whole : `${head}${quote}${escapeHtml(next)}${quote}`;
  });
  if (file.kind === "html") return html;
  return html
    .replace(MARKDOWN_LINKS, (whole, head: string, angle?: string, bare?: string) => {
      // <…> の中でも、% が付いていれば符号化した住所として読む
      const plain = angle !== undefined && !/%[0-9A-F]{2}/i.test(angle);
      const next = movedLink(angle ?? bare ?? "", file, places, plain);
      if (next === null) return whole;
      return angle === undefined ? head + next : `${head}<${next}>`;
    })
    .replace(AUTO_LINKS, (whole, url: string) => {
      const next = movedLink(url, file, places, false);
      return next === null ? whole : `<${next}>`;
    });
}

/** コードブロックの外だけに edit を当てる（中は、コードの引用や、そのときの出力の記録なので変えない） */
export function outsideCode(text: string, kind: "markdown" | "html", edit: (part: string) => string): string {
  if (kind === "html") {
    // 開始タグ（<script src="…"> など）は直し、中身だけを残す。外・開始タグ・中身の順に並ぶ
    return text
      .split(/(<(?:pre|script|style)\b[^>]*>)([\s\S]*?)(?=<\/(?:pre|script|style)>)/i)
      .map((part, i) => (i % 3 === 2 ? part : edit(part)))
      .join("");
  }
  const out: string[] = [];
  let open: string | null = null;
  let part: string[] = [];
  const flush = () => {
    if (part.length > 0) out.push(open === null ? edit(part.join("\n")) : part.join("\n"));
    part = [];
  };
  for (const line of text.split("\n")) {
    const fence = /^[\s>]*(?:(?:[-*+]|\d+[.)])\s+)*(`{3,}|~{3,})(.*)$/.exec(line.replace(/\r$/, ""));
    if (open === null && fence && !(fence[1][0] === "`" && fence[2].includes("`"))) {
      flush();
      open = fence[1];
      part.push(line);
    } else if (open !== null && fence && fence[1][0] === open[0] && fence[1].length >= open.length && fence[2].trim() === "") {
      part.push(line);
      flush();
      open = null;
    } else part.push(line);
  }
  flush();
  return out.join("\n");
}

/** ノート 1 つの文を直す（変わらなければ同じ文） */
export const movedNoteText = (text: string, file: TextFile, places: TextPlaces): string =>
  outsideCode(text, file.kind, (part) => movedTextPaths(movedLinks(part, file, places), places.own, places.areaBefore));
