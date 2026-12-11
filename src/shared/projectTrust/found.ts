// 見つけた AI の設定の読み方（純粋。コア・画面・スマホで同じ）: 信頼の確かめに出す一覧の要約・AI ごとの MCP・まだ答えていない / 使わない MCP・
// 入力欄の上に出す信頼の確かめと、作業を始めさせない理由（信頼の確かめと同じ決まりから導く）
import type { ProviderId } from "@shared/settings/types";
import type { FoundConfig, FoundMcp, McpDecision, TrustState } from "./types";

/** 覚えるときの MCP の鍵（設定ファイルと名前。同じ名前でも AI ごとの設定ファイルが違えば別の MCP） */
export const mcpKey = (m: { file: string; name: string }): string => `${m.file}\u0000${m.name}`;

/** 何も見つけていない（置き場がない・共通のプロジェクト） */
export const noFound = (): FoundConfig => ({ places: [], hooks: [], mcps: [], plugins: [], files: [], more_files: false, unreadable: [] });

/** その AI が起動する作業場所の MCP */
export const mcpsOf = (found: FoundConfig, provider: ProviderId): FoundMcp[] => found.mcps.filter((m) => m.provider === provider);

/** まだだれも答えていない MCP（その AI の。信頼したときにあった MCP は「使う」と覚えるので、あとから増えたものだけが残る） */
export function pendingMcps(found: FoundConfig, decisions: readonly McpDecision[], provider: ProviderId): FoundMcp[] {
  const answered = new Set(decisions.map(mcpKey));
  return mcpsOf(found, provider).filter((m) => !answered.has(mcpKey(m)));
}

/** 使わないにした MCP（その AI の） */
export function skippedMcps(found: FoundConfig, decisions: readonly McpDecision[], provider: ProviderId): FoundMcp[] {
  const skipped = new Set(decisions.filter((d) => d.answer === "skip").map(mcpKey));
  return mcpsOf(found, provider).filter((m) => skipped.has(mcpKey(m)));
}

/** 信頼の確かめと始めさせない理由を決める材料（stopsEach: その AI が MCP を 1 つずつ止めて始められる） */
export interface TrustInput {
  trust: TrustState | null;
  found: FoundConfig;
  decisions: readonly McpDecision[];
  provider: ProviderId;
  stopsEach: boolean;
}

/**
 * 入力欄の上の信頼の確かめ: 未確認で置き場がある（信頼する／しない）/ 信頼していない（AI は使えない・信頼する）/ その AI の MCP が増えた（使う／使わない。
 * started: 止めて始めた）/ 1 つずつ止められない AI で、使わないにした MCP がある（この作業場所ではその AI を使えない）/ 出さない（null）
 */
export type TrustConfirm =
  | { kind: "ask" }
  | { kind: "untrusted" }
  | { kind: "new_mcps"; mcps: FoundMcp[]; started: boolean }
  | { kind: "skipped_mcps"; mcps: FoundMcp[] };

/** 信頼の確かめ（stoppedNow: このチャットのいまか最後の作業が、まだ答えていないので止めて始めた MCP の鍵） */
export function trustConfirmOf(input: TrustInput, stoppedNow: ReadonlySet<string> = new Set()): TrustConfirm | null {
  const { trust, found, decisions, provider, stopsEach } = input;
  if (trust === "untrusted") return { kind: "untrusted" };
  if (trust === null) return found.places.length > 0 ? { kind: "ask" } : null;
  const pending = pendingMcps(found, decisions, provider);
  if (pending.length > 0) return { kind: "new_mcps", mcps: pending, started: pending.some((m) => stoppedNow.has(mcpKey(m))) };
  const skipped = stopsEach ? [] : skippedMcps(found, decisions, provider);
  return skipped.length > 0 ? { kind: "skipped_mcps", mcps: skipped } : null;
}

/** 作業を始めさせない理由（信頼の確かめの種類と同じ。増えた MCP は、1 つずつ止められる AI なら止めて始めるので理由にしない） */
export type StartHold = TrustConfirm["kind"];

/** 作業を始めさせない理由（null = 始めてよい。止める MCP はコアが実行ごとに渡す） */
export function startHoldOf(input: TrustInput): StartHold | null {
  const trustConfirm = trustConfirmOf(input);
  if (!trustConfirm || (trustConfirm.kind === "new_mcps" && input.stopsEach)) return null;
  return trustConfirm.kind;
}

/**
 * 作業を始めるときに止める MCP（1 つずつ止められる AI の、まだ答えていない・使わないにしたもの。止められない AI はそもそも始めないので空。
 * 信頼していない・未確認のプロジェクトでは作業を始めないので空）
 */
export function stoppedMcpsOf(input: TrustInput): FoundMcp[] {
  if (!input.stopsEach || input.trust !== "trusted") return [];
  return [...pendingMcps(input.found, input.decisions, input.provider), ...skippedMcps(input.found, input.decisions, input.provider)];
}

/** 人の答えを待つ理由か（チャットを回答待ちにする。信頼していない・使わないにしたは、答えを変えるまで待たない） */
export const awaitsAnswer = (hold: StartHold): boolean => hold === "ask" || hold === "new_mcps";

/** 数（10 からは「個」） */
export const countWord = (n: number): string => (n < 10 ? `${n} つ` : `${n} 個`);

/** フックのきっかけか（PreToolUse などの大文字で始まる名前。statusLine・notify などは決まった時に動くコマンド） */
const isHookEvent = (event: string): boolean => /^[A-Z]/.test(event);

/** 信頼の確かめの一覧の要約（「PreToolUse のフック 2 つ・MCP サーバー 1 つ」。何もなければ置き場の名前と「中身なし」） */
export function foundSummary(found: FoundConfig): string {
  const hooks = found.hooks.filter((h) => isHookEvent(h.event));
  const events = [...new Set(hooks.map((h) => h.event))];
  const parts = [
    hooks.length === 0 ? null : events.length === 1 ? `${events[0]} のフック ${countWord(hooks.length)}` : `フック ${countWord(hooks.length)}`,
    found.hooks.length > hooks.length ? `コマンド ${countWord(found.hooks.length - hooks.length)}` : null,
    found.mcps.length > 0 ? `MCP サーバー ${countWord(found.mcps.length)}` : null,
    found.plugins.length > 0 ? `プラグイン ${countWord(found.plugins.length)}` : null,
    found.files.length > 0 ? `そのほかのファイル ${countWord(found.files.length)}${found.more_files ? "以上" : ""}` : null,
    found.unreadable.length > 0 ? `読めない設定ファイル ${countWord(found.unreadable.length)}` : null,
  ].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join("・") : `${found.places.join("・")}（中身なし）`;
}


/** 一覧の 1 行（見出し・コマンドか URL（なければ null）・書いてある設定ファイル（なければ null）） */
export interface FoundRow {
  head: string;
  code: string | null;
  file: string | null;
}

/** 「見つけたもの」を開いたときの一覧（種類ごと。空の種類は出さない。コマンドは全文で見せる） */
export function foundSections(found: FoundConfig): { title: string; rows: FoundRow[] }[] {
  const plain = (head: string): FoundRow => ({ head, code: null, file: null });
  const sections = [
    { title: "フック", rows: found.hooks.filter((h) => isHookEvent(h.event)).map((h) => ({ head: h.matcher ? `${h.event}（${h.matcher}）` : h.event, code: h.command, file: h.file })) },
    { title: "決まった時に動くコマンド", rows: found.hooks.filter((h) => !isHookEvent(h.event)).map((h) => ({ head: h.event, code: h.command, file: h.file })) },
    { title: "MCP サーバー", rows: found.mcps.map((m) => ({ head: m.name, code: m.command, file: m.file })) },
    { title: "プラグイン", rows: found.plugins.map((p) => ({ head: p.name, code: null, file: p.file })) },
    { title: "そのほかのファイル", rows: [...found.files.map(plain), ...(found.more_files ? [plain("ほかにもあります")] : [])] },
    { title: "読めない設定ファイル", rows: found.unreadable.map(plain) },
  ];
  return sections.filter((section) => section.rows.length > 0);
}
