// プロジェクトの設定の「信頼」の欄の中身（純粋）: 状態の呼び名と説明・押せるボタンと送るもの・覚えた MCP とまだ答えていない MCP の行
import { trustRequestOf, type TrustRequest } from "@shared/projectTrust/confirm";
import { mcpKey } from "@shared/projectTrust/found";
import { CONFIG_PLACES, TRUST_STATE_LABELS, UNCONFIRMED_LABEL, type FoundConfig, type McpAnswer, type ProjectTrust } from "@shared/projectTrust/types";
import { PROVIDER_LABELS } from "@shared/settings/types";

/** 欄のボタン（信頼する・信頼しない・信頼を取り消す） */
export const TRUST_SETTINGS_ACTIONS = ["trust", "distrust", "revoke"] as const;
export type TrustSettingsAction = (typeof TRUST_SETTINGS_ACTIONS)[number];
export const TRUST_SETTINGS_ACTION_LABELS: Record<TrustSettingsAction, string> = { trust: "信頼する", distrust: "信頼しない", revoke: "信頼を取り消す" };

/**
 * MCP の 1 行（key は mcpKey。answer: 覚えた答えで、null はまだ答えていない。present: 本体の作業場所の設定にいまもある。
 * ai: 起動する AI の名前（設定にないものは分からないので null））
 */
export interface TrustMcpRow {
  key: string;
  file: string;
  name: string;
  answer: McpAnswer | null;
  present: boolean;
  ai: string | null;
}

export interface TrustSettingsView {
  /** 状態の呼び名（未確認・信頼済み・信頼していない） */
  state: string;
  note: string;
  actions: TrustSettingsAction[];
  mcps: TrustMcpRow[];
}

/** 状態の説明（found は本体の作業場所で見つけたもの。未確認で置き場がなければ聞かずに使える） */
function noteOf(trust: ProjectTrust["trust"], found: FoundConfig): string {
  if (trust === "trusted") return "リポジトリのフック・MCP サーバーを、AI と一緒に砂場の外で動かします。MCP は増えたときだけ、入力欄の上で使うか聞き直します。";
  if (trust === "untrusted") return "このプロジェクトでは AI を使えません。読むこと・ノート・ターミナルなど、AI 以外の機能は使えます。";
  if (found.places.length > 0) return "まだ決めていません。チャットを開くと、入力欄の上で信頼するか聞きます。";
  return `AI の設定の置き場（${CONFIG_PLACES.join("・")}）がないので、聞かずに AI を使えます。置き場ができたら、チャットを開いたときに聞きます。`;
}

function actionsOf(trust: ProjectTrust["trust"], found: FoundConfig): TrustSettingsAction[] {
  if (trust === "trusted") return ["revoke"];
  if (trust === "untrusted") return ["trust"];
  return found.places.length > 0 ? ["trust", "distrust"] : [];
}

const byFileName = (a: TrustMcpRow, b: TrustMcpRow): number => a.file.localeCompare(b.file) || a.name.localeCompare(b.name);

/**
 * 欄の中身。MCP は覚えた答えをすべて並べ（信頼を取り消しても答えは残り、信頼し直したときに使う）、信頼しているときは
 * まだ答えていない MCP を先に並べる（未確認・信頼していないときは、信頼したときに見つけたものを全部「使う」と覚えるので並べない）
 */
export function trustSettingsOf(trust: ProjectTrust, found: FoundConfig): TrustSettingsView {
  const foundByKey = new Map(found.mcps.map((m) => [mcpKey(m), m]));
  const answered = new Set(trust.mcps.map(mcpKey));
  const decided = trust.mcps.map((d): TrustMcpRow => {
    const now = foundByKey.get(mcpKey(d));
    return { key: mcpKey(d), file: d.file, name: d.name, answer: d.answer, present: now !== undefined, ai: now ? PROVIDER_LABELS[now.provider] : null };
  });
  const pending =
    trust.trust === "trusted"
      ? [...foundByKey.values()]
          .filter((m) => !answered.has(mcpKey(m)))
          .map((m): TrustMcpRow => ({ key: mcpKey(m), file: m.file, name: m.name, answer: null, present: true, ai: PROVIDER_LABELS[m.provider] }))
      : [];
  return {
    state: trust.trust ? TRUST_STATE_LABELS[trust.trust] : UNCONFIRMED_LABEL,
    note: noteOf(trust.trust, found),
    actions: actionsOf(trust.trust, found),
    mcps: [...pending.sort(byFileName), ...decided.sort(byFileName)],
  };
}

/** ボタンで送るもの（信頼したら、信頼の確かめと同じく本体の作業場所で見つけた MCP を「使う」と覚える。取り消すと信頼していないになり、覚えた答えは残す） */
export const trustSettingsRequest = (action: TrustSettingsAction, found: FoundConfig): TrustRequest =>
  trustRequestOf(action === "trust" ? "trust" : "distrust", { kind: "ask" }, found);
