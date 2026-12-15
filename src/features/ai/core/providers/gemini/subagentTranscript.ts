import fs from "node:fs";
import path from "node:path";
import type { EffortLevel } from "@shared/settings/types";

const AGY_THOUGHT_LEVELS: ReadonlySet<EffortLevel> = new Set(["low", "medium", "high", "xhigh"]);
const isAgyThoughtLevel = (value: string): value is EffortLevel => AGY_THOUGHT_LEVELS.has(value as EffortLevel);

export interface ParsedAgyModel {
  model: string;
  effort: EffortLevel | null;
}

/**
 * agy の transcript（PLANNER_RESPONSE.model）や PreInvocation の modelName を、モデル ID と推論の深さに分ける。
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

/**
 * Antigravity CLI（agy）のサブエージェント実行記録（transcript_full.jsonl / transcript.jsonl）を
 * バイト位置カーソルで安全に増分読み込みする純粋・読み取り専用ヘルパー
 */

export interface AgyTranscriptToolCall {
  name: string;
  args?: unknown;
}

export interface AgyTranscriptStep {
  step_index: number;
  type: string;
  status?: string;
  source?: string;
  model?: string;
  thinking?: string;
  content?: string;
  error?: string;
  exit_code?: number;
  tool_calls?: AgyTranscriptToolCall[];
  input_tokens?: number;
  output_tokens?: number;
  cache_read_tokens?: number;
}

export interface TranscriptCursor {
  filePath: string | null;
  ino: number;
  byteOffset: number;
}

export const createTranscriptCursor = (): TranscriptCursor => ({ filePath: null, ino: 0, byteOffset: 0 });

/** 子会話の transcript.jsonl の既定パス */
export const defaultTranscriptPath = (agyDir: string, conversationId: string): string =>
  path.join(agyDir, "brain", conversationId, ".system_generated", "logs", "transcript.jsonl");

/** 子会話の transcript_full.jsonl（tool_calls 全文入り）の既定パス */
export const defaultFullTranscriptPath = (agyDir: string, conversationId: string): string =>
  path.join(agyDir, "brain", conversationId, ".system_generated", "logs", "transcript_full.jsonl");

/**
 * 読むべきログファイルを選ぶ。send_message 等が省略されない transcript_full.jsonl を優先し、
 * まだ生成されていない・古い形式の場合は transcript.jsonl へフォールバックする
 */
export function resolveTranscriptPath(agyDir: string, conversationId: string, logPath: string | null): string | null {
  const candidates: string[] = [];
  if (logPath) candidates.push(path.join(path.dirname(logPath), "transcript_full.jsonl"));
  candidates.push(defaultFullTranscriptPath(agyDir, conversationId));
  if (logPath) candidates.push(logPath);
  candidates.push(defaultTranscriptPath(agyDir, conversationId));
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/** 子会話のログから最新のモデル名を読む（未生成・未記録なら null） */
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

function parseStepLine(line: string): AgyTranscriptStep | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const obj = JSON.parse(trimmed) as Partial<AgyTranscriptStep> | null;
    if (!obj || typeof obj !== "object") return null;
    if (typeof obj.step_index !== "number" || typeof obj.type !== "string") return null;
    return obj as AgyTranscriptStep;
  } catch {
    return null;
  }
}

/**
 * JSONL ログを前回の byteOffset から増分読み込みする。
 * UTF-8 マルチバイト文字の分断と書込途中行を避けるため、通常時は最後の改行（0x0a）までだけを読み進め、
 * finalFlush 時のみ末尾改行のない完結 JSON 行も取り込む
 */
export function readTranscriptDelta(
  filePath: string,
  cursor: TranscriptCursor,
  opts?: { finalFlush?: boolean },
): AgyTranscriptStep[] {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return [];
  }
  // ファイル切り替え（compact → full 等）・inode 置換・切り詰めが起きたら先頭から読み直す
  if (cursor.filePath !== filePath || cursor.ino !== stat.ino || stat.size < cursor.byteOffset) {
    cursor.filePath = filePath;
    cursor.ino = stat.ino;
    cursor.byteOffset = 0;
  }
  const remaining = stat.size - cursor.byteOffset;
  if (remaining <= 0) return [];

  const buf = Buffer.allocUnsafe(remaining);
  let bytesRead = 0;
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, "r");
    bytesRead = fs.readSync(fd, buf, 0, remaining, cursor.byteOffset);
  } catch {
    return [];
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
  if (bytesRead <= 0) return [];

  const chunk = buf.subarray(0, bytesRead);
  const lastNl = chunk.lastIndexOf(0x0a);
  const steps: AgyTranscriptStep[] = [];
  if (lastNl >= 0) {
    const text = chunk.subarray(0, lastNl + 1).toString("utf8");
    cursor.byteOffset += lastNl + 1;
    for (const line of text.split("\n")) {
      const parsed = parseStepLine(line);
      if (parsed) steps.push(parsed);
    }
  }
  if (opts?.finalFlush && lastNl + 1 < bytesRead) {
    const tail = chunk.subarray(lastNl + 1).toString("utf8");
    const parsed = parseStepLine(tail);
    if (parsed) {
      cursor.byteOffset += bytesRead - (lastNl + 1);
      steps.push(parsed);
    }
  }
  return steps;
}

/** PLANNER_RESPONSE の使用トークン合計（入力・出力・キャッシュ読込のいずれも無ければ null） */
export function stepTokensOf(step: AgyTranscriptStep): number | null {
  const parts = [step.input_tokens, step.output_tokens, step.cache_read_tokens].filter(
    (n): n is number => typeof n === "number" && Number.isFinite(n),
  );
  if (parts.length === 0) return null;
  return parts.reduce((sum, n) => sum + n, 0);
}
