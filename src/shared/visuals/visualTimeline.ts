// コアの MCP ハンドラが保存した図イベント（visual）と、AI の記録のツール呼び出し（既知・未知ラッパー）を 1 対 1 で照合する（PC・コア・スマホ共通）
import { claudeToolOf, isSubagentTool, toolKindOf } from "@shared/ai/claudeTools";
import type { ChatEvent, ChatEventOf } from "@shared/chat/chatEvent";
import { AI_SHOW_VISUAL_TOOL, AI_UPDATE_VISUAL_TOOL } from "@shared/chat/indexedTools";
import { SHOW_VISUAL_RESULT_MARK, UPDATE_VISUAL_RESULT_MARK, splitVisualTurns, visualIdOf } from "@shared/chat/visualEvent";

/** 既知の図を描く／描き直すツールか */
export function isKnownVisualTool(name: string): boolean {
  return name === AI_SHOW_VISUAL_TOOL || name === AI_UPDATE_VISUAL_TOOL;
}

/** 既知の図以外のツール（組み込みツールや他の Kickoff MCP ツール）。未知ラッパー照合の誤爆を防ぐため候補から外す */
function isNonVisualKnownTool(name: string): boolean {
  return !isKnownVisualTool(name) && (toolKindOf(name) !== null || claudeToolOf(name) !== null || isSubagentTool(name) || name.startsWith("mcp__kickoff_"));
}

/** 失敗ツールの結果文字列がコアのエラー文を含むか（生の文字と JSON エスケープ後の両方を許容） */
function errorResultMatches(content: string, errorText: string): boolean {
  if (!errorText) return false;
  if (content.includes(errorText)) return true;
  const escaped = JSON.stringify(errorText).slice(1, -1);
  return escaped !== "" && content.includes(escaped);
}

interface TurnCallPair {
  use: ChatEventOf<"tool_use">;
  result?: ChatEventOf<"tool_result">;
  parent: string | undefined;
}

/** 1 ターン内の図イベントとツール呼び出しの照合結果 */
interface TurnVisualMatchResult {
  /** ツール呼び出し ID（tool_use.data.id）→ 紐付いた図イベント */
  byCallId: Map<string, ChatEventOf<"visual">>;
  /** 図イベント ID → 紐付いた呼び出しが持っていた parent（事後確定用） */
  ownerParentByVisualId: Map<number, string>;
  /** どのツール呼び出しとも紐付かなかった図イベント（古い順） */
  unmatched: ChatEventOf<"visual">[];
}

const isBracketed = (v: ChatEventOf<"visual">, pair: TurnCallPair) => pair.use.id < v.id && v.id < pair.result!.id;
const parentCompatible = (v: ChatEventOf<"visual">, pair: TurnCallPair) => (v.data.parent !== undefined ? pair.parent === v.data.parent : true);

/** 既知ツール名（show_visual / update_visual）と結果が一致するか */
function matchesKnownCall(v: ChatEventOf<"visual">, pair: TurnCallPair): boolean {
  if (!isKnownVisualTool(pair.use.data.name)) return false;
  const d = v.data;
  const result = pair.result!.data;
  if (d.action === "show") return pair.use.data.name === AI_SHOW_VISUAL_TOOL && !result.is_error && visualIdOf(result.content) === d.visual_id;
  if (d.action === "update") return pair.use.data.name === AI_UPDATE_VISUAL_TOOL && !result.is_error && visualIdOf(result.content) === d.visual_id;
  const expected = d.tool === "show" ? AI_SHOW_VISUAL_TOOL : AI_UPDATE_VISUAL_TOOL;
  return pair.use.data.name === expected && result.is_error && errorResultMatches(result.content, d.error);
}

/** 未知ラッパー（call_mcp_tool など）の候補に一致するか（一致時の優先順位も返す。不一致は null） */
function wrapperScore(v: ChatEventOf<"visual">, pair: TurnCallPair): number | null {
  if (isKnownVisualTool(pair.use.data.name) || isNonVisualKnownTool(pair.use.data.name)) return null;
  const d = v.data;
  const result = pair.result!.data;
  if (d.action === "show") {
    if (result.is_error || visualIdOf(result.content) !== d.visual_id || result.content.includes(UPDATE_VISUAL_RESULT_MARK)) return null;
    return result.content.includes(SHOW_VISUAL_RESULT_MARK) ? 0 : 1;
  }
  if (d.action === "update") {
    if (result.is_error || visualIdOf(result.content) !== d.visual_id || result.content.includes(SHOW_VISUAL_RESULT_MARK)) return null;
    return result.content.includes(UPDATE_VISUAL_RESULT_MARK) ? 0 : 1;
  }
  return errorResultMatches(result.content, d.error) ? (result.is_error ? 0 : 1) : null;
}

/**
 * 1 ターン分の記録の中で、コアが保存した visual イベントと tool_use/tool_result を 1 対 1 で照合する。
 * 同じ visual_id や失敗文を持つ既知ツールと未知ラッパーが同一ターンに混在しても取り違えないよう、
 * 呼び出し〜結果に挟まれている組（use.id < v.id < result.id）を既知→未知の順で先に結び、次に非挟まれの組を結ぶ
 */
function matchTurnVisuals(turnEvents: readonly ChatEvent[]): TurnVisualMatchResult {
  const byCallId = new Map<string, ChatEventOf<"visual">>();
  const ownerParentByVisualId = new Map<number, string>();
  const visuals: ChatEventOf<"visual">[] = [];
  const calls: TurnCallPair[] = [];
  const pairsByCallId = new Map<string, TurnCallPair>();

  for (const e of turnEvents) {
    if (e.type === "tool_use") {
      const pair: TurnCallPair = { use: e, parent: e.data.parent };
      calls.push(pair);
      pairsByCallId.set(e.data.id, pair);
    } else if (e.type === "tool_result") {
      const pair = pairsByCallId.get(e.data.tool_use_id);
      if (!pair) continue;
      pair.result = e;
      if (pair.parent === undefined && e.data.parent !== undefined) pair.parent = e.data.parent;
    } else if (e.type === "visual") {
      visuals.push(e);
    }
  }

  if (visuals.length === 0) return { byCallId, ownerParentByVisualId, unmatched: [] };

  const usedCalls = new Set<string>();
  const matchedVisualIds = new Set<number>();
  const bind = (v: ChatEventOf<"visual">, pair: TurnCallPair) => {
    usedCalls.add(pair.use.data.id);
    matchedVisualIds.add(v.id);
    byCallId.set(pair.use.data.id, v);
    if (pair.parent !== undefined) ownerParentByVisualId.set(v.id, pair.parent);
  };

  const runPass = (scoreOf: (v: ChatEventOf<"visual">, pair: TurnCallPair) => number | null) => {
    for (const v of visuals) {
      if (matchedVisualIds.has(v.id)) continue;
      let best: { pair: TurnCallPair; score: number } | null = null;
      for (const pair of calls) {
        if (usedCalls.has(pair.use.data.id) || !pair.result || !parentCompatible(v, pair)) continue;
        const score = scoreOf(v, pair);
        if (score === null) continue;
        if (!best || score < best.score || (score === best.score && pair.use.id < best.pair.use.id)) best = { pair, score };
      }
      if (best) bind(v, best.pair);
    }
  };

  // 1: 既知ツール名（挟まれている） / 2: 未知ラッパー（挟まれている） / 3: 既知ツール名（それ以外） / 4: 未知ラッパー（それ以外）
  runPass((v, pair) => (isBracketed(v, pair) && matchesKnownCall(v, pair) ? 0 : null));
  runPass((v, pair) => (isBracketed(v, pair) ? wrapperScore(v, pair) : null));
  runPass((v, pair) => (matchesKnownCall(v, pair) ? 0 : null));
  runPass((v, pair) => wrapperScore(v, pair));
  // 5: error イベントのみ、既知ツール名かつ挟まれた範囲で CLI がエラー文言を書き換えた場合を救う
  runPass((v, pair) => {
    if (v.data.action !== "error" || !isBracketed(v, pair)) return null;
    const expected = v.data.tool === "show" ? AI_SHOW_VISUAL_TOOL : AI_UPDATE_VISUAL_TOOL;
    return pair.use.data.name === expected && pair.result!.data.is_error ? 0 : null;
  });

  return { byCallId, ownerParentByVisualId, unmatched: visuals.filter((v) => !matchedVisualIds.has(v.id)) };
}

/** 記録全体における図イベントとタイムライン上の位置・末尾フォールバックの対応表 */
export interface VisualBindings {
  /** ツール呼び出し ID（tool_use.data.id）→ 紐付いた図イベント */
  byCallId: Map<string, ChatEventOf<"visual">>;
  /** 図イベント ID → 紐付いた呼び出しが持っていた parent（事後確定用） */
  ownerParentByVisualId: Map<number, string>;
  /** 完了したターンの result イベント ID → その位置の直前に末尾出しするメイン（parent なし）の未紐づけ図イベント一覧 */
  fallbackBeforeResult: Map<number, ChatEventOf<"visual">[]>;
  /** parent ありかつ未紐づけの図イベント ID（サブエージェント詳細での孤立表示用） */
  orphanInScope: Set<number>;
}

/** 全記録をターンごとに照合し、呼び出し位置への置換・作業終了後の末尾フォールバック・サブエージェント孤立分を振り分ける */
export function planVisualBindings(events: readonly ChatEvent[]): VisualBindings {
  const byCallId = new Map<string, ChatEventOf<"visual">>();
  const ownerParentByVisualId = new Map<number, string>();
  const fallbackBeforeResult = new Map<number, ChatEventOf<"visual">[]>();
  const orphanInScope = new Set<number>();

  for (const turn of splitVisualTurns(events)) {
    const { byCallId: turnByCall, ownerParentByVisualId: turnParents, unmatched } = matchTurnVisuals(turn.events);
    for (const [callId, v] of turnByCall) byCallId.set(callId, v);
    for (const [visualEventId, ownerParent] of turnParents) ownerParentByVisualId.set(visualEventId, ownerParent);
    const fallback: ChatEventOf<"visual">[] = [];
    for (const v of unmatched) {
      if (v.data.parent !== undefined) orphanInScope.add(v.id);
      else if (turn.result) fallback.push(v);
    }
    if (turn.result && fallback.length > 0) fallbackBeforeResult.set(turn.result.id, fallback);
  }

  return { byCallId, ownerParentByVisualId, fallbackBeforeResult, orphanInScope };
}
