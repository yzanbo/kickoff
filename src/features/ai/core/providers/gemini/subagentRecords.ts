import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import type { EffortLevel } from "@shared/settings/types";

/**
 * Antigravity CLI（agy 1.5.30）のローカル実行記録（親会話 DB の steps と子会話の transcript.jsonl）を読み取る純粋・読み取り専用ヘルパー
 */

/** protobuf の入れ子をたどる深さの上限 */
const MAX_PROTO_DEPTH = 3;
/** agy 1.5.30 の thought_level 候補（Codex 固有の ultra / persistent 等をモデル名から誤分割しない） */
const AGY_THOUGHT_LEVELS: ReadonlySet<EffortLevel> = new Set(["low", "medium", "high", "xhigh"]);
const isAgyThoughtLevel = (value: string): value is EffortLevel => AGY_THOUGHT_LEVELS.has(value as EffortLevel);

export interface AgySubagentLink {
  toolCallId: string;
  conversationId: string;
  logPath: string | null;
}

export interface ParsedAgyModel {
  model: string;
  effort: EffortLevel | null;
}

export interface ReadParentSubagentLinksOptions {
  afterIdx?: number;
  onCursor?: (idx: number) => void;
  /** 対象 ID 以外も含め、解決できたリンクを通知する（先行 DB 書込をキャッシュしカーソル進行後に取りこぼさないため） */
  onAnyLink?: (link: AgySubagentLink) => void;
}

/**
 * agy の transcript.jsonl（PLANNER_RESPONSE.model）や PreInvocation の modelName を、モデル ID と推論の深さに分ける。
 * agy 1.5.30 は "gemini-4-neon-high"・"gemini-4-hydrogen-tiered-high"・"claude-sonnet-5-5-medium" のように末尾に深さを付け、
 * 深さのないモデル（"gemini-3.5-flash-lite"・"gemini-pro-orchestrator-neon"）は付けない。確認できない深さは null のまま返す
 */
export function parseAgyTranscriptModel(raw: string, knownModels: readonly string[] = []): ParsedAgyModel | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (knownModels.includes(trimmed)) return { model: trimmed, effort: null };
  const dash = trimmed.lastIndexOf("-");
  if (dash > 0) {
    const suffix = trimmed.slice(dash + 1);
    if (isAgyThoughtLevel(suffix)) {
      const base = trimmed.slice(0, dash);
      if (knownModels.includes(base)) return { model: base, effort: suffix };
      const untiered = base.endsWith("-tiered") ? base.slice(0, -"-tiered".length) : base;
      return { model: untiered || base, effort: suffix };
    }
  }
  return { model: trimmed, effort: null };
}

/** protobuf の varint を 1 つ読む（壊れたバイト列なら null） */
function readVarint(buf: Uint8Array, offset: number): { value: number; next: number } | null {
  let value = 0;
  let shift = 0;
  let i = offset;
  while (i < buf.length && shift < 53) {
    const b = buf[i++];
    value += (b & 0x7f) * 2 ** shift;
    if ((b & 0x80) === 0) return { value, next: i };
    shift += 7;
  }
  return null;
}

/** protobuf の wire=0 varint を最大 10 バイトまで読み飛ばす（負の int32/int64 や 64bit 値も扱える） */
function skipVarint(buf: Uint8Array, offset: number): number | null {
  let i = offset;
  for (let count = 0; count < 10 && i < buf.length; count++) {
    if ((buf[i++] & 0x80) === 0) return i;
  }
  return null;
}

/** バイト列を UTF-8 の表示可能文字列として読む（制御文字を含むバイナリなら null） */
function decodeText(bytes: Uint8Array): string | null {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) return null;
    }
    return text;
  } catch {
    return null;
  }
}

/** protobuf メッセージのフィールド（番号と length-delimited の生バイト列）を列挙する */
function protoBytesFields(buf: Uint8Array): { field: number; bytes: Uint8Array }[] | null {
  const out: { field: number; bytes: Uint8Array }[] = [];
  let i = 0;
  while (i < buf.length) {
    const tag = readVarint(buf, i);
    if (!tag) return null;
    i = tag.next;
    const field = Math.floor(tag.value / 8);
    const wire = tag.value & 7;
    if (field <= 0) return null;
    if (wire === 0) {
      const next = skipVarint(buf, i);
      if (next === null) return null;
      i = next;
    } else if (wire === 1) {
      if (i + 8 > buf.length) return null;
      i += 8;
    } else if (wire === 2) {
      const len = readVarint(buf, i);
      if (!len || len.value < 0 || len.next + len.value > buf.length) return null;
      const start = len.next;
      const end = start + len.value;
      out.push({ field, bytes: buf.subarray(start, end) });
      i = end;
    } else if (wire === 5) {
      if (i + 4 > buf.length) return null;
      i += 4;
    } else {
      return null;
    }
  }
  return out;
}

/** JSON 文字列の断片から conversationId と logAbsoluteUri を取り出す（Go encoding/json のエスケープを JSON.parse で復元する） */
function parseCreatedSubagentOutput(text: string): { conversationId: string; logPath: string | null } | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as { conversationId?: unknown; logAbsoluteUri?: unknown };
    const cid = typeof parsed.conversationId === "string" ? parsed.conversationId.trim() : "";
    if (!cid) return null;
    const uri = typeof parsed.logAbsoluteUri === "string" ? parsed.logAbsoluteUri.trim() : "";
    let logPath: string | null = null;
    if (uri.startsWith("file://")) {
      try {
        logPath = fileURLToPath(uri);
      } catch {
        logPath = null;
      }
    }
    return { conversationId: cid, logPath };
  } catch {
    return null;
  }
}

/** 入力メタデータ（f5）配下から invoke_subagent の toolCallId を探す */
function findInvokeToolCallId(buf: Uint8Array, depth: number): string | null {
  const fields = protoBytesFields(buf);
  if (!fields) return null;
  let f1: string | null = null;
  let f2: string | null = null;
  for (const item of fields) {
    if (item.field === 1 && item.bytes.length > 0 && item.bytes.length <= 200) f1 ??= decodeText(item.bytes);
    else if (item.field === 2 && item.bytes.length === "invoke_subagent".length) f2 ??= decodeText(item.bytes);
  }
  if (f1 && f2 === "invoke_subagent") return f1;
  if (depth >= MAX_PROTO_DEPTH) return null;
  for (const item of fields) {
    if (item.bytes.length < 4) continue;
    const nested = findInvokeToolCallId(item.bytes, depth + 1);
    if (nested) return nested;
  }
  return null;
}

/** 出力フィールド（f5 以外）配下から Created subagent JSON を探す */
function findCreatedOutput(buf: Uint8Array, depth: number): { conversationId: string; logPath: string | null } | null {
  if (buf.length >= 20) {
    const direct = decodeText(buf);
    if (direct && direct.includes('"conversationId"')) {
      const parsed = parseCreatedSubagentOutput(direct);
      if (parsed) return parsed;
    }
  }
  const fields = protoBytesFields(buf);
  if (!fields) return null;
  for (const item of fields) {
    if (item.bytes.length >= 20) {
      const text = decodeText(item.bytes);
      if (text && text.includes('"conversationId"')) {
        const parsed = parseCreatedSubagentOutput(text);
        if (parsed) return parsed;
      }
    }
    if (depth < MAX_PROTO_DEPTH && item.bytes.length >= 4) {
      const nested = findCreatedOutput(item.bytes, depth + 1);
      if (nested) return nested;
    }
  }
  return null;
}

/**
 * 親会話 DB の step_payload 1 行から invoke_subagent の toolCallId と出力（conversationId・logPath）を分離して調べる。
 * 入力（f5）と出力（f140 等）を分けることで Prompt 内の例示 JSON による誤抽出を防ぐ
 */
function inspectInvokeSubagentStep(payload: Uint8Array): { toolCallId: string | null; link: AgySubagentLink | null } {
  const root = protoBytesFields(payload);
  if (!root) return { toolCallId: null, link: null };
  let toolCallId: string | null = null;
  let created: { conversationId: string; logPath: string | null } | null = null;
  for (const item of root) {
    if (item.field === 5) {
      if (!toolCallId && item.bytes.length >= 4) toolCallId = findInvokeToolCallId(item.bytes, 1);
    } else if (!created && item.bytes.length >= 4) {
      created = findCreatedOutput(item.bytes, 1);
    }
  }
  if (!toolCallId || !created) return { toolCallId, link: null };
  return { toolCallId, link: { toolCallId, conversationId: created.conversationId, logPath: created.logPath } };
}

/**
 * 親会話 DB の steps.step_payload（protobuf）1 行から、invoke_subagent の toolCallId と子 conversationId の組を取り出す。
 * 同じ step に両方が入っている場合だけ返す（並行起動しても別個体の行とは混ざらない）
 */
export function extractInvokeSubagentLink(payload: Uint8Array): AgySubagentLink | null {
  return inspectInvokeSubagentStep(payload).link;
}

/** 親会話の SQLite DB から、対象 toolCallId に対応する子会話 ID を読み取る（読み取り専用・失敗時は空） */
export function readParentSubagentLinks(
  dbPath: string,
  wantedToolCallIds: ReadonlySet<string>,
  opts?: ReadParentSubagentLinksOptions,
): Map<string, AgySubagentLink> {
  const result = new Map<string, AgySubagentLink>();
  if (wantedToolCallIds.size === 0 || !fs.existsSync(dbPath)) return result;
  const afterIdx = opts?.afterIdx ?? -1;
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    db.exec("PRAGMA busy_timeout = 200;");
    const stmt = db.prepare("SELECT idx, step_payload FROM steps WHERE idx > ? AND step_payload IS NOT NULL ORDER BY idx");
    let nextCursor = afterIdx;
    let cursorBlocked = false;
    for (const row of stmt.iterate(afterIdx) as Iterable<{ idx: number; step_payload: unknown }>) {
      const idx = typeof row.idx === "number" ? row.idx : null;
      if (row.step_payload instanceof Uint8Array) {
        const { toolCallId, link } = inspectInvokeSubagentStep(row.step_payload);
        if (link) {
          opts?.onAnyLink?.(link);
          if (wantedToolCallIds.has(link.toolCallId)) result.set(link.toolCallId, link);
        } else if (toolCallId) {
          // まだ出力（f140）が書き込まれていない invoke_subagent 行があればカーソルを止める
          cursorBlocked = true;
        }
      }
      if (!cursorBlocked && idx !== null) nextCursor = idx;
      if (result.size === wantedToolCallIds.size) break;
    }
    if (nextCursor > afterIdx) opts?.onCursor?.(nextCursor);
  } catch {
    // 書き込み直後のロックや未作成時は次の周期で読み直す
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
  return result;
}

/** 子会話の transcript.jsonl から最新のモデル名を読む（未生成・未記録なら null） */
export function readTranscriptModel(transcriptPath: string): string | null {
  if (!fs.existsSync(transcriptPath)) return null;
  try {
    const content = fs.readFileSync(transcriptPath, "utf8");
    let model: string | null = null;
    for (const line of content.split("\n")) {
      if (!line.includes('"model"')) continue;
      try {
        const obj = JSON.parse(line) as { model?: unknown };
        if (typeof obj.model === "string" && obj.model.trim() !== "") model = obj.model.trim();
      } catch {
        // 書き込み途中の末尾行は無視する
      }
    }
    return model;
  } catch {
    return null;
  }
}

/** 子会話の transcript.jsonl の既定パス */
export const defaultTranscriptPath = (agyDir: string, conversationId: string): string =>
  path.join(agyDir, "brain", conversationId, ".system_generated", "logs", "transcript.jsonl");
