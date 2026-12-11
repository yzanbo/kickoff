// 入力欄の上の信頼の帯の文・ボタンと、押したときに送るもの・送れない理由（純粋。Mac の画面とスマホで同じ。帯の種類は found.ts の trustBannerOf）
import { foundSummary, mcpKey, type StartHold, type TrustBanner } from "./found";
import { TRUST_MCPS_MAX, type McpRef, type TrustBody } from "./contract";
import type { FoundConfig, FoundMcp, McpAnswer } from "./types";

/** 帯のボタン（信頼する・信頼しない・増えた MCP を使う・使わない） */
export type TrustAction = "trust" | "distrust" | "use" | "skip";

const ACTION_LABELS: Record<TrustAction, string> = { trust: "信頼する", distrust: "信頼しない", use: "使う", skip: "使わない" };

/** MCP の名前の並び（同じ名前は 1 つ。「db・web」） */
export const mcpNames = (mcps: readonly FoundMcp[]): string => [...new Set(mcps.map((m) => m.name))].join("・");

/** 帯の MCP の注意（信頼する前は動かして確かめない。動かすと、止めたかった「知らないプログラムが勝手に動く」になる） */
const MCP_NOT_RUN = "MCP は設定ファイルに書いてあるものを並べているだけで、まだ動かしていないので、つながるかは分かりません。";

/** 帯の文（見出し・MCP の名前の行・説明。なければ null） */
export interface BannerText {
  title: string;
  mcps: string | null;
  note: string | null;
}

/** 帯の文（providerLabel: チャットの AI の名前） */
export function bannerText(banner: TrustBanner, found: FoundConfig, providerLabel: string): BannerText {
  switch (banner.kind) {
    case "ask":
      return {
        title: `このプロジェクトには AI の設定があります（${foundSummary(found)}）`,
        mcps: found.mcps.length > 0 ? `MCP サーバー: ${mcpNames(found.mcps)}` : null,
        note: `信頼すると、リポジトリのフック・MCP サーバーが、AI と一緒に砂場の外で動きます。人から受け取ったリポジトリなら、中身を確かめてから選んでください。${found.mcps.length > 0 ? MCP_NOT_RUN : ""}`,
      };
    case "untrusted":
      return { title: "このプロジェクトを信頼していないので、AI は使えません", mcps: null, note: "読むこと・ノート・ターミナルなど、AI 以外の機能は使えます。" };
    case "new_mcps":
      return banner.started
        ? { title: `増えた MCP（${mcpNames(banner.mcps)}）を止めて始めました`, mcps: null, note: "使うと、つなぎ直してから使います。" }
        : { title: `このプロジェクトの MCP が増えました（${mcpNames(banner.mcps)}）`, mcps: null, note: MCP_NOT_RUN };
    case "skipped_mcps":
      return {
        title: `使わないにした MCP（${mcpNames(banner.mcps)}）があるので、この作業場所では ${providerLabel} を使えません`,
        mcps: null,
        note: `${providerLabel} は MCP を 1 つずつ止められません。使うに変えるか、ほかの AI に替えると使えます。`,
      };
  }
}

/** 帯のボタン（先頭がすすめるもの） */
export function bannerActions(banner: TrustBanner): TrustAction[] {
  switch (banner.kind) {
    case "ask":
      return ["trust", "distrust"];
    case "untrusted":
      return ["trust"];
    case "new_mcps":
      return ["use", "skip"];
    case "skipped_mcps":
      return ["use"];
  }
}

/** ボタンの文（使わないにした MCP を使うに戻すボタンは「使うに変える」） */
export const actionLabel = (action: TrustAction, banner: TrustBanner): string => (banner.kind === "skipped_mcps" && action === "use" ? "使うに変える" : ACTION_LABELS[action]);

/** 覚える MCP（同じものは 1 つ。上限まで） */
function refsOf(mcps: readonly FoundMcp[]): McpRef[] {
  const seen = new Map<string, McpRef>();
  for (const m of mcps) if (!seen.has(mcpKey(m))) seen.set(mcpKey(m), { file: m.file, name: m.name });
  return [...seen.values()].slice(0, TRUST_MCPS_MAX);
}

/** 押したボタンで送るもの（信頼を決める = PUT …/trust・MCP に答える = POST …/trust/mcps） */
export type TrustRequest = { kind: "decide"; body: TrustBody } | { kind: "answer"; answers: (McpRef & { answer: McpAnswer })[] };

/**
 * 押したボタンで送るもの。信頼したら、作業場所で見つけた MCP を全部「使う」と覚える（帯に並べた MCP は、信頼すれば全部動く）。
 * 増えた MCP・使わないにした MCP への答えは、帯に並べたものに同じ答え
 */
export function trustRequestOf(action: TrustAction, banner: TrustBanner, found: FoundConfig): TrustRequest {
  if (action === "trust") return { kind: "decide", body: { trust: "trusted", mcps: refsOf(found.mcps) } };
  if (action === "distrust") return { kind: "decide", body: { trust: "untrusted", mcps: [] } };
  const mcps = banner.kind === "new_mcps" || banner.kind === "skipped_mcps" ? banner.mcps : [];
  return { kind: "answer", answers: refsOf(mcps).map((m) => ({ ...m, answer: action })) };
}

/** 送れない理由（入力欄の送信ボタンの説明。送れるなら undefined。止めて始めた MCP の帯は、作業を止めない） */
export function blockReason(banner: TrustBanner | null, providerLabel: string): string | undefined {
  if (!banner) return undefined;
  switch (banner.kind) {
    case "ask":
      return "このプロジェクトを信頼するか決めるまで、送れません";
    case "untrusted":
      return "このプロジェクトを信頼していないので、AI は使えません";
    case "new_mcps":
      return banner.started ? undefined : "増えた MCP を使うか決めるまで、送れません";
    case "skipped_mcps":
      return `使わないにした MCP があるので、この作業場所では ${providerLabel} を使えません`;
  }
}

/** 作業を始めさせない理由の文（コアが新しい作業を断る・送信待ちに留めるときと、回答待ちの説明） */
export function holdReason(hold: StartHold, providerLabel: string): string {
  switch (hold) {
    case "ask":
      return "このプロジェクトを信頼するか決めるまで、AI は始められません";
    case "untrusted":
      return "このプロジェクトを信頼していないので、AI は使えません";
    case "new_mcps":
      return `増えた MCP を使うか決めるまで、${providerLabel} は始められません`;
    case "skipped_mcps":
      return `使わないにした MCP があるので、この作業場所では ${providerLabel} を使えません`;
  }
}
