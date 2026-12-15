// 秘密の値の見分け方と伏せ字（すべてのプロジェクト・管理者の設定ファイル用。純粋）。
// 名前は語で区切って判定し（key 単独や apiKeyHelper など後ろに語が続くものは伏せない）、
// 値の形（GitHub・OpenAI・Slack・AWS・Google・JWT 等）と NAME=VALUE のコマンド内トークンも拾う
import {
  findTomlSecretSpans,
  isPlaceholderValue,
  isSecretKeyName,
  splitIdentifierWords,
  type SecretSpan,
} from "./secretScanners";
import type { AiConfigFormat } from "./types";

export { isSecretKeyName, splitIdentifierWords, type SecretSpan };

/** 伏せ字の既定の表示 */
export const SECRET_MASK = "●●●";

/** 決まった形のトークンの正規表現（値のどこに入っていても伏せる） */
const TOKEN_PATTERNS: readonly RegExp[] = [
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g,
  /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\bnpm_[A-Za-z0-9]{20,}\b/g,
  /\bpypi-[A-Za-z0-9_-]{20,}\b/g,
  /\bhf_[A-Za-z0-9]{20,}\b/g,
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
];

/** Bearer <トークン>（値の部分だけを伏せる） */
const BEARER_PATTERN = /\bBearer\s+([A-Za-z0-9._~+/=-]{12,})/g;

/** コマンド文字列などの NAME=VALUE（NAME が秘密の名前なら VALUE だけを伏せる） */
const INLINE_ASSIGN_PATTERN = /\b([A-Za-z_][A-Za-z0-9_]{2,})=(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s"',;)\]}`\\]+))/g;

function scanJsonStringEnd(text: string, start: number): number {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === "\\") i++;
    else if (text[i] === '"') return i;
  }
  return text.length - 1;
}

/** JSON / JSONC から env オブジェクトの中身と秘密名のキーの文字列値を拾う */
function findJsonSecretSpans(text: string): SecretSpan[] {
  const spans: SecretSpan[] = [];
  const stack: { kind: "obj" | "arr"; inEnv: boolean; expectKey: boolean; currentKey: string | null }[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === "/" && text[i + 1] === "/") {
      const nl = text.indexOf("\n", i + 2);
      i = nl === -1 ? text.length : nl + 1;
      continue;
    }
    if (ch === "/" && text[i + 1] === "*") {
      const close = text.indexOf("*/", i + 2);
      i = close === -1 ? text.length : close + 2;
      continue;
    }
    if (ch === "{") {
      const parent = stack[stack.length - 1];
      const inEnv = parent?.kind === "obj" && parent.currentKey !== null && splitIdentifierWords(parent.currentKey).at(-1) === "env";
      stack.push({ kind: "obj", inEnv, expectKey: true, currentKey: null });
      i++;
      continue;
    }
    if (ch === "[") {
      stack.push({ kind: "arr", inEnv: false, expectKey: false, currentKey: null });
      i++;
      continue;
    }
    if (ch === "}" || ch === "]") {
      stack.pop();
      const parent = stack[stack.length - 1];
      if (parent?.kind === "obj") parent.currentKey = null;
      i++;
      continue;
    }
    if (ch === ",") {
      const top = stack[stack.length - 1];
      if (top?.kind === "obj") {
        top.expectKey = true;
        top.currentKey = null;
      }
      i++;
      continue;
    }
    if (ch === ":") {
      const top = stack[stack.length - 1];
      if (top?.kind === "obj") top.expectKey = false;
      i++;
      continue;
    }
    if (ch === '"') {
      const end = scanJsonStringEnd(text, i);
      const inner = text.slice(i + 1, end);
      const top = stack[stack.length - 1];
      if (top?.kind === "obj" && top.expectKey) {
        top.currentKey = inner;
      } else if (top?.kind === "obj" && !top.expectKey && top.currentKey !== null && !isPlaceholderValue(inner)) {
        if (top.inEnv) spans.push({ start: i + 1, end, kind: "env" });
        else if (isSecretKeyName(top.currentKey)) spans.push({ start: i + 1, end, kind: "key_name" });
      }
      i = end + 1;
      continue;
    }
    i++;
  }
  return spans;
}

/** 任意のテキスト中から決まった形のトークンと NAME=VALUE を拾う */
function findPatternSecretSpans(text: string): SecretSpan[] {
  const spans: SecretSpan[] = [];
  for (const re of TOKEN_PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      spans.push({ start: m.index, end: m.index + m[0].length, kind: "token_pattern" });
    }
  }
  BEARER_PATTERN.lastIndex = 0;
  let bm: RegExpExecArray | null;
  while ((bm = BEARER_PATTERN.exec(text)) !== null) {
    const token = bm[1]!;
    if (!isPlaceholderValue(token)) {
      const start = bm.index + bm[0].length - token.length;
      spans.push({ start, end: start + token.length, kind: "token_pattern" });
    }
  }
  INLINE_ASSIGN_PATTERN.lastIndex = 0;
  let im: RegExpExecArray | null;
  while ((im = INLINE_ASSIGN_PATTERN.exec(text)) !== null) {
    const key = im[1]!;
    const val = im[2] ?? im[3] ?? im[4] ?? "";
    if (!isSecretKeyName(key) || isPlaceholderValue(val)) continue;
    const eqPos = im.index + key.length + 1;
    const quoteOffset = im[2] !== undefined || im[3] !== undefined ? 1 : 0;
    const start = eqPos + quoteOffset;
    spans.push({ start, end: start + val.length, kind: "inline_assignment" });
  }
  return spans;
}

/** 重なった範囲を 1 つにまとめる（開始位置の昇順） */
function mergeSpans(spans: SecretSpan[]): SecretSpan[] {
  if (spans.length <= 1) return spans;
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: SecretSpan[] = [sorted[0]!];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i]!;
    const prev = out[out.length - 1]!;
    if (cur.start <= prev.end) {
      if (cur.end > prev.end) out[out.length - 1] = { ...prev, end: cur.end };
    } else {
      out.push(cur);
    }
  }
  return out;
}

/** ファイル全文から伏せるべき範囲をすべて返す（開始位置の昇順・重なりなし） */
export function findSecretSpans(content: string, format: AiConfigFormat): SecretSpan[] {
  const spans: SecretSpan[] = [];
  if (format === "json" || format === "jsonc") spans.push(...findJsonSecretSpans(content));
  else if (format === "toml") spans.push(...findTomlSecretSpans(content));
  spans.push(...findPatternSecretSpans(content));
  return mergeSpans(spans.filter((s) => s.end > s.start));
}

/** 全文の秘密を伏せ字に置き換えた文を返す */
export function maskSecretText(content: string, spans: readonly SecretSpan[], mask = SECRET_MASK): string {
  if (spans.length === 0) return content;
  let out = "";
  let pos = 0;
  for (const s of spans) {
    if (s.start > pos) out += content.slice(pos, s.start);
    out += mask;
    pos = s.end;
  }
  if (pos < content.length) out += content.slice(pos);
  return out;
}

/** 選んだ範囲 [selStart, selEnd) だけを伏せ字にした文を返す（AI に渡す引用に使う） */
export function maskSelectionText(content: string, spans: readonly SecretSpan[], selStart: number, selEnd: number, mask = SECRET_MASK): string {
  if (selEnd <= selStart) return "";
  const clipped: SecretSpan[] = [];
  for (const s of spans) {
    if (s.end <= selStart || s.start >= selEnd) continue;
    clipped.push({ ...s, start: Math.max(s.start, selStart) - selStart, end: Math.min(s.end, selEnd) - selStart });
  }
  return maskSecretText(content.slice(selStart, selEnd), clipped, mask);
}
