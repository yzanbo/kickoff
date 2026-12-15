// コアの MCP ハンドラが chat_events に直接保存する図の記録の形と共通判定（shared/chat と shared/visuals・mobile の両方から読む）
import { claudeToolOf, isSubagentTool, toolKindOf } from "@shared/ai/claudeTools";
import { AI_SHOW_VISUAL_TOOL, AI_UPDATE_VISUAL_TOOL } from "./indexedTools";

/** 図の種類（SVG・HTML・Mermaid） */
export const VISUAL_KINDS = ["svg", "html", "mermaid"] as const;
export type VisualKind = (typeof VISUAL_KINDS)[number];
export const isVisualKind = (v: unknown): v is VisualKind => typeof v === "string" && (VISUAL_KINDS as readonly string[]).includes(v);

/** 図の ID の形（「v-」と英小文字・数字 8 文字） */
const VISUAL_ID = /^v-[a-z0-9]{8}$/;
export const isVisualId = (id: string) => VISUAL_ID.test(id);

/** ツールの結果の文に入れる図の ID の印（画面とコアがここから ID を読む） */
export const visualIdLine = (id: string) => `visual_id: ${id}`;

/** ツールの結果の文から図の ID を読む（なければ null） */
export function visualIdOf(result: string): string | null {
  return /visual_id: (v-[a-z0-9]{8})/.exec(result)?.[1] ?? null;
}

/** show_visual / update_visual の成功応答に含まれる特徴の文（未知ラッパー照合で描く／描き直しを見分ける） */
export const SHOW_VISUAL_RESULT_MARK = "を返答のこの位置に描きました。";
export const UPDATE_VISUAL_RESULT_MARK = "図を元の位置で描き直しました。";

/** 既知の図を描く／描き直すツールか */
export function isKnownVisualTool(name: string): boolean {
  return name === AI_SHOW_VISUAL_TOOL || name === AI_UPDATE_VISUAL_TOOL;
}

/** 既知の図以外のツール（組み込みツールや他の Kickoff MCP ツール）。未知ラッパー照合の誤爆を防ぐため候補から外す */
export function isNonVisualKnownTool(name: string): boolean {
  return !isKnownVisualTool(name) && (toolKindOf(name) !== null || claudeToolOf(name) !== null || isSubagentTool(name) || name.startsWith("mcp__kickoff_"));
}

/** 失敗ツールの結果文字列がコアのエラー文を含むか（生の文字と JSON エスケープ後の両方を許容） */
export function errorResultMatches(content: string, errorText: string): boolean {
  if (!errorText) return false;
  if (content.includes(errorText)) return true;
  const escaped = JSON.stringify(errorText).slice(1, -1);
  return escaped !== "" && content.includes(escaped);
}

/**
 * コアの MCP ハンドラ（show_visual / update_visual）が chat_events に直接残す追記型の図イベント。
 * - show: 新しい図（lead は図の前の文）
 * - update: 既存の図の描き直し（title は省略時にも引き継いだ確定済みの題名、title_changed は題名が変わったときだけ true）
 * - error: 入力エラー・存在しない ID などの失敗（code は長いとき切り詰めて code_truncated: true）
 * - parent: サブエージェントの呼び出しと紐付いた後に事後確定する（メインは省略）
 */
export type VisualEventData =
  | {
      type: "visual";
      action: "show";
      visual_id: string;
      kind: VisualKind;
      code: string;
      title?: string;
      lead: string;
      parent?: string;
    }
  | {
      type: "visual";
      action: "update";
      visual_id: string;
      code: string;
      title?: string;
      title_changed?: true;
      parent?: string;
    }
  | {
      type: "visual";
      action: "error";
      tool: "show" | "update";
      error: string;
      visual_id?: string;
      kind?: VisualKind;
      title?: string;
      code?: string;
      code_truncated?: true;
      parent?: string;
    };

/** 作業の終わり（result）で記録をターンごとに分ける（最後の作業中のターンは result が null） */
export function splitVisualTurns<E extends { type: string }>(events: readonly E[]): { events: E[]; result: Extract<E, { type: "result" }> | null }[] {
  const turns: { events: E[]; result: Extract<E, { type: "result" }> | null }[] = [];
  let current: E[] = [];
  for (const e of events) {
    if (e.type === "result") {
      turns.push({ events: current, result: e as Extract<E, { type: "result" }> });
      current = [];
    } else {
      current.push(e);
    }
  }
  if (current.length > 0) turns.push({ events: current, result: null });
  return turns;
}
