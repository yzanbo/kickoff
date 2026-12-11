// 入力欄の上の MCP のピルとダイアログの中身（純粋。コアと画面で同じ）: AI が知らせた様子・Kickoff が止めたもの・作業場所で見つけたものを 1 つの一覧にし、
// ピルの文（「MCP 4」「MCP 3・1 つ止めている」「MCP 1 つ失敗」）を決める。Kickoff の道具は AI が知らせる前に外してあるので、ここには来ない
import type { McpServerStatus } from "@shared/ai/mcpStatus";
import type { ProviderId } from "@shared/settings/types";
import type { McpRef } from "./contract";
import { countWord, mcpKey } from "./found";
import type { FoundMcp, McpDecision } from "./types";

/** ダイアログの行の状態（AI が知らせる 4 つ・止めている・まだ動かしていない・様子が分からない = 様子を知らせない AI） */
export const MCP_ROW_STATES = ["connected", "failed", "needs_auth", "pending", "stopped", "not_started", "unknown"] as const;
export type McpRowState = (typeof MCP_ROW_STATES)[number];

export const MCP_ROW_STATE_LABELS: Record<McpRowState, string> = {
  connected: "つながった",
  failed: "失敗",
  needs_auth: "ログインが要る",
  pending: "つないでいる最中",
  stopped: "止めている",
  not_started: "まだ動かしていない",
  unknown: "様子は分からない",
};

/** 赤く見せる状態（失敗・ログインが要る。利用者が直すもの） */
export const isMcpTrouble = (state: McpRowState): boolean => state === "failed" || state === "needs_auth";

/** ダイアログの 1 行 */
export interface McpRow {
  name: string;
  /** どこの設定か（作業場所の設定ファイルの相対パスか、画面の言葉） */
  place: string;
  state: McpRowState;
  /** 失敗の理由（なければ null） */
  error: string | null;
}

/** AI の言う設定の範囲 → 画面の言葉（Claude の McpServerStatus の source・scope） */
const SCOPE_PLACES: Partial<Record<string, string>> = {
  project: "作業場所の設定",
  user: "利用者の設定",
  local: "利用者の設定（このプロジェクトだけ）",
  claudeai: "claude.ai のコネクター",
  plugin: "プラグイン",
  managed: "管理者の設定",
  enterprise: "管理者の設定",
  agent: "サブエージェントの設定",
  dynamic: "作業の途中で足した設定",
};

/** 作業場所の MCP として名前で当てる範囲（Claude の .mcp.json は project、止めて始めて途中で起動したものは dynamic。範囲を言わない AI は null） */
const PROJECT_SCOPES = new Set<string | null>([null, "project", "dynamic"]);

function placeOf(server: McpServerStatus, found: readonly FoundMcp[]): string {
  const project = found.find((m) => m.name === server.name);
  if (project && PROJECT_SCOPES.has(server.scope)) return project.file;
  return (server.scope === null ? undefined : SCOPE_PLACES[server.scope]) ?? "作業場所の外の設定";
}

/** 一覧を作る材料 */
export interface McpRowsInput {
  /** その AI が起動する作業場所の MCP（mcpsOf） */
  found: readonly FoundMcp[];
  /** 覚えた答え（使わないにしたものは、始める前から「止めている」） */
  decisions: readonly McpDecision[];
  /** このチャットのいまか最後の作業が止めて始めた MCP */
  stopped: readonly McpRef[];
  /** AI が知らせた様子（このチャットのいまか最後の作業の。まだ知らせがなければ null） */
  servers: readonly McpServerStatus[] | null;
  /** その AI が様子を知らせるか（できること mcp_status。知らせない AI は名前だけ） */
  reports: boolean;
}

/** ダイアログの行（AI が知らせたもの → 止めたもの → 作業場所で見つけた、まだ知らせのないもの。名前で 1 つずつ） */
export function mcpRowsOf({ found, decisions, stopped, servers, reports }: McpRowsInput): McpRow[] {
  const rows = new Map<string, McpRow>();
  for (const s of servers ?? []) rows.set(s.name, { name: s.name, place: placeOf(s, found), state: s.state, error: s.error });
  for (const m of stopped) if (!rows.has(m.name)) rows.set(m.name, { name: m.name, place: m.file, state: "stopped", error: null });
  const skipped = new Set(decisions.filter((d) => d.answer === "skip").map(mcpKey));
  for (const m of found) {
    if (rows.has(m.name)) continue;
    rows.set(m.name, { name: m.name, place: m.file, state: skipped.has(mcpKey(m)) ? "stopped" : reports ? "not_started" : "unknown", error: null });
  }
  return [...rows.values()];
}

/** 入力欄の上のピル（trouble: 赤く見せる） */
export interface McpPill {
  text: string;
  trouble: boolean;
}

/** ピルの文（MCP が 1 つもなければ出さない = null。失敗・ログインが要るがあれば、その数を赤く。止めているものがあれば数を添える） */
export function mcpPillOf(rows: readonly McpRow[]): McpPill | null {
  if (rows.length === 0) return null;
  const trouble = rows.filter((r) => isMcpTrouble(r.state)).length;
  if (trouble > 0) return { text: `MCP ${countWord(trouble)}失敗`, trouble: true };
  const stopped = rows.filter((r) => r.state === "stopped").length;
  return { text: stopped > 0 ? `MCP ${rows.length}・${countWord(stopped)}止めている` : `MCP ${rows.length}`, trouble: false };
}

/** ログインが要るときの案内（AI ごと。Kickoff の中ではログインできないので、その AI の CLI で入る道を伝える。ない AI は状態だけ） */
export const MCP_LOGIN_HINTS: Partial<Record<ProviderId, (name: string) => string>> = {
  claude: () => "ターミナルで claude を開き、/mcp から、この MCP サーバーにログインしてください",
  codex: (name) => `ターミナルで codex mcp login ${name} を流して、この MCP サーバーにログインしてください`,
};
