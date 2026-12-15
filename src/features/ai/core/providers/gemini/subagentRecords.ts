import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { isEffortLevel } from "@shared/ai/effort";
import type { EffortLevel } from "@shared/settings/types";

/**
 * Antigravity CLI（agy 1.5.30）のローカル実行記録（親会話 DB の steps と子会話の transcript.jsonl）を読み取る純粋・読み取り専用ヘルパー
 */

/** protobuf の入れ子をたどる深さの上限 */
const MAX_PROTO_DEPTH = 3;

export interface AgySubagentLink {
  toolCallId: string;
  conversationId: string;
  logPath: string | null;
}

export interface ParsedAgyModel {
  model: string;
  effort: EffortLevel | null;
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
    if (isEffortLevel(suffix)) {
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
      const v = readVarint(buf, i);
      if (!v) return null;
      i = v.next;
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

/** JSON 文字列の断片から conversationId と logAbsoluteUri を取り出す */
function parseCreatedSubagentOutput(text: string): { conversationId: string; logPath: string | null } | null {
  const cid = /"conversationId"\s*:\s*"([^"]+)"/.exec(text)?.[1]?.trim();
  if (!cid) return null;
  const uri = /"logAbsoluteUri"\s*:\s*"([^"]+)"/.exec(text)?.[1]?.trim();
  let logPath: string | null = null;
  if (uri && uri.startsWith("file://")) {
    try {
      logPath = fileURLToPath(uri);
    } catch {
      logPath = null;
    }
  }
  return { conversationId: cid, logPath };
}

/**
 * 親会話 DB の steps.step_payload（protobuf）1 行から、invoke_subagent の toolCallId と子 conversationId の組を取り出す。
 * 同じ step に両方が入っている場合だけ返す（並行起動しても別個体の行とは混ざらない）
 */
export function extractInvokeSubagentLink(payload: Uint8Array): AgySubagentLink | null {
  let toolCallId: string | null = null;
  let created: { conversationId: string; logPath: string | null } | null = null;

  const walk = (buf: Uint8Array, depth: number) => {
    const fields = protoBytesFields(buf);
    if (!fields) return;
    let f1: string | null = null;
    let f2: string | null = null;
    for (const item of fields) {
      if (item.field === 1 && item.bytes.length > 0 && item.bytes.length <= 200) f1 ??= decodeText(item.bytes);
      else if (item.field === 2 && item.bytes.length === "invoke_subagent".length) f2 ??= decodeText(item.bytes);
    }
    if (f1 && f2 === "invoke_subagent") toolCallId ??= f1;

    for (const item of fields) {
      if (!created && item.bytes.length >= 20) {
        const text = decodeText(item.bytes);
        if (text && text.includes('"conversationId"')) created = parseCreatedSubagentOutput(text);
      }
      if (depth < MAX_PROTO_DEPTH && item.bytes.length >= 4 && (!toolCallId || !created)) {
        walk(item.bytes, depth + 1);
      }
    }
  };

  walk(payload, 0);
  if (!toolCallId || !created) return null;
  const found: { conversationId: string; logPath: string | null } = created;
  return { toolCallId, conversationId: found.conversationId, logPath: found.logPath };
}

/** 親会話の SQLite DB から、対象 toolCallId に対応する子会話 ID を読み取る（読み取り専用・失敗時は空） */
export function readParentSubagentLinks(dbPath: string, wantedToolCallIds: ReadonlySet<string>): Map<string, AgySubagentLink> {
  const result = new Map<string, AgySubagentLink>();
  if (wantedToolCallIds.size === 0 || !fs.existsSync(dbPath)) return result;
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const rows = db.prepare("SELECT step_payload FROM steps WHERE step_payload IS NOT NULL ORDER BY idx").all() as { step_payload: unknown }[];
    for (const row of rows) {
      if (!(row.step_payload instanceof Uint8Array)) continue;
      const link = extractInvokeSubagentLink(row.step_payload);
      if (link && wantedToolCallIds.has(link.toolCallId)) result.set(link.toolCallId, link);
    }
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
