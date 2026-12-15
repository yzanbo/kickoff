import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { decodeText, protoBytesFields, protoFields, readNestedText } from "./proto";

export {
  defaultFullTranscriptPath,
  defaultTranscriptPath,
  parseAgyTranscriptModel,
  readTranscriptModel,
  resolveTranscriptPath,
  type ParsedAgyModel,
} from "./subagentTranscript";

/**
 * Antigravity CLI（agy）の親会話・子会話 SQLite DB（steps.step_payload）を読み取り専用で解析するヘルパー
 */

/** protobuf の入れ子をたどる深さの上限 */
const MAX_PROTO_DEPTH = 3;

export interface AgySubagentLink {
  toolCallId: string;
  conversationId: string;
  logPath: string | null;
}

export type AgyParentNotice =
  | { kind: "idle"; conversationId: string; response: string }
  | { kind: "message"; conversationId: string; content: string };

export interface ReadParentSubagentLinksOptions {
  afterIdx?: number;
  onCursor?: (idx: number) => void;
  /** 対象 ID 以外も含め、解決できたリンクを通知する（先行 DB 書込をキャッシュしカーソル進行後に取りこぼさないため） */
  onAnyLink?: (link: AgySubagentLink) => void;
}

/** JSON 文字列の断片から conversationId と logAbsoluteUri を取り出す（Go encoding/json のエスケープを JSON.parse で復元する） */
export function parseCreatedSubagentOutput(text: string): { conversationId: string; logPath: string | null } | null {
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

/** SQLite DB を読み取り専用・短ロック待ちで安全に開いて閉じる（不在・ロック競合時は fallback） */
function withReadonlyDb<T>(dbPath: string, fallback: T, fn: (db: DatabaseSync) => T): T {
  if (!fs.existsSync(dbPath)) return fallback;
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    db.exec("PRAGMA busy_timeout = 200;");
    return fn(db);
  } catch {
    return fallback;
  } finally {
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
}

/** 親会話の SQLite DB から、対象 toolCallId に対応する子会話 ID を読み取る（読み取り専用・失敗時は空） */
export function readParentSubagentLinks(
  dbPath: string,
  wantedToolCallIds: ReadonlySet<string>,
  opts?: ReadParentSubagentLinksOptions,
): Map<string, AgySubagentLink> {
  const result = new Map<string, AgySubagentLink>();
  if (wantedToolCallIds.size === 0) return result;
  const afterIdx = opts?.afterIdx ?? -1;
  return withReadonlyDb(dbPath, result, (db) => {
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
    return result;
  });
}

/** DB に記録済みの最大 step idx を返す（再開時の開始ベースライン取得用。未生成・空なら -1） */
export function readMaxStepIdx(dbPath: string): number {
  return withReadonlyDb(dbPath, -1, (db) => {
    const row = db.prepare("SELECT MAX(idx) AS maxIdx FROM steps").get() as { maxIdx?: unknown } | undefined;
    return typeof row?.maxIdx === "number" ? row.maxIdx : -1;
  });
}

const IDLE_NOTICE_RE = /^Subagent\s+([A-Za-z0-9_-]+)\s+has gone idle\.(?:\s*This was the subagent's most recent response:\s*([\s\S]*))?$/;

/** steps 表を idx > afterIdx の昇順で読み取り専用走査し、進んだ最大 idx を返す */
function scanStepRows(dbPath: string, afterIdx: number, onRow: (idx: number, payload: Uint8Array) => void): number {
  return withReadonlyDb(dbPath, afterIdx, (db) => {
    let maxIdx = afterIdx;
    const stmt = db.prepare("SELECT idx, step_payload FROM steps WHERE idx > ? AND step_payload IS NOT NULL ORDER BY idx");
    for (const row of stmt.iterate(afterIdx) as Iterable<{ idx: number; step_payload: unknown }>) {
      if (typeof row.idx !== "number") continue;
      if (row.idx > maxIdx) maxIdx = row.idx;
      if (row.step_payload instanceof Uint8Array) onRow(row.idx, row.step_payload);
    }
    return maxIdx;
  });
}

/**
 * 親会話 DB の SYSTEM_MESSAGE（f1=101）1 行から、サブエージェントの idle 終了通知または
 * agent_message（send_message 本文全文）を抽出する。USER_INPUT（f1=14）や通常ツール行は除外する
 */
export function extractParentSubagentNotice(payload: Uint8Array): AgyParentNotice | null {
  const root = protoFields(payload);
  if (!root) return null;
  const stepType = root.find((f) => f.field === 1 && f.wire === 0);
  if (!stepType || stepType.wire !== 0 || stepType.varint !== 101) return null;
  const f114 = root.find((f) => f.field === 114 && f.wire === 2);
  if (!f114 || f114.wire !== 2) return null;
  const msgFields = protoBytesFields(f114.bytes);
  if (!msgFields) return null;

  const findField = (field: number) => msgFields.find((f) => f.field === field)?.bytes;
  const summaryText = findField(1) ? decodeText(findField(1)!) : null;
  const header = summaryText?.split("content=", 1)[0] ?? "";
  const msgType = findField(3) ? decodeText(findField(3)!) : null;
  const metaBytes = findField(2);
  const detailBytes = findField(4);
  const detailFields = detailBytes ? protoBytesFields(detailBytes) : null;

  const senderBytes = detailFields?.find((f) => f.field === 3)?.bytes;
  const sender = (senderBytes ? decodeText(senderBytes) : null) ?? (/\bsender=([A-Za-z0-9_-]+)/.exec(header)?.[1] ?? null);
  const detailBodyBytes = detailFields?.find((f) => f.field === 4)?.bytes;
  const body = (detailBodyBytes ? decodeText(detailBodyBytes) : null) ?? (metaBytes ? readNestedText(metaBytes, [10, 1]) : null);

  if (sender === "system") {
    const idleText = body ?? (summaryText?.match(/\bcontent=([\s\S]*)$/)?.[1] ?? null);
    const matched = idleText ? IDLE_NOTICE_RE.exec(idleText.trim()) : null;
    return matched ? { kind: "idle", conversationId: matched[1], response: (matched[2] ?? "").trim() } : null;
  }
  if (msgType === "agent_message" && sender && !sender.includes("/") && body !== null) {
    return { kind: "message", conversationId: sender.trim(), content: body };
  }
  return null;
}

/** 親会話 DB から afterIdx より後のサブエージェント通知（idle・agent_message）を読む */
export function readParentSubagentNotices(dbPath: string, afterIdx: number): { notices: AgyParentNotice[]; maxIdx: number } {
  const notices: AgyParentNotice[] = [];
  const maxIdx = scanStepRows(dbPath, afterIdx, (_idx, payload) => {
    const notice = extractParentSubagentNotice(payload);
    if (notice) notices.push(notice);
  });
  return { notices, maxIdx };
}

/** 子会話 DB の step_payload 1 行から PLANNER_RESPONSE の tool_calls 実 ID 配列（f20.f7.f1）と単体ステップ実 ID（f5.f4.f1）を抽出する */
export function extractStepCallIds(payload: Uint8Array): { plannerCallIds: string[]; stepCallId: string | null } {
  const root = protoBytesFields(payload);
  if (!root) return { plannerCallIds: [], stepCallId: null };
  const plannerCallIds: string[] = [];
  let stepCallId: string | null = null;
  for (const item of root) {
    if (item.field === 20) {
      for (const pf of protoBytesFields(item.bytes) ?? []) {
        if (pf.field !== 7) continue;
        const callId = readNestedText(pf.bytes, [1]);
        if (callId) plannerCallIds.push(callId);
      }
    } else if (item.field === 5 && !stepCallId) {
      stepCallId = readNestedText(item.bytes, [4, 1]);
    }
  }
  return { plannerCallIds, stepCallId };
}

/** 子会話 DB から afterIdx より後の step_index ごとの実 call_id マップを増分取得する */
export function readChildStepCallIds(
  dbPath: string,
  afterIdx = -1,
): { plannerCalls: Map<number, string[]>; stepCallIds: Map<number, string>; maxIdx: number } {
  const plannerCalls = new Map<number, string[]>();
  const stepCallIds = new Map<number, string>();
  const maxIdx = scanStepRows(dbPath, afterIdx, (idx, payload) => {
    const { plannerCallIds, stepCallId } = extractStepCallIds(payload);
    if (plannerCallIds.length > 0) plannerCalls.set(idx, plannerCallIds);
    if (stepCallId) stepCallIds.set(idx, stepCallId);
  });
  return { plannerCalls, stepCallIds, maxIdx };
}
