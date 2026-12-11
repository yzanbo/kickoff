import { useState } from "react";
import { providerShortName } from "@shared/ai/providers";
import type { UsageWindow } from "@shared/ai/types";
import { usageErrorOf, type ProviderUsage } from "@shared/ai/usage";
import type { ProviderId } from "@shared/settings/types";
import { planUsageStore, refreshPlanUsage } from "@/features/ai/ui/stores/usage";
import { useKeyedStore, useKeyedStores } from "@/foundation/ui/store/useStore";
import type { UsageGroup } from "./usageGroups";

/**
 * その AI のプランの使用枠（使用枠の店 stores/usage.ts。初回は API から取得し、以降はサーバーからのイベントで更新する）と、手で取り直す操作。
 * provider が undefined なら何も読まない（プランの枠でないまとまり）。
 * リセットまでの残り時間を進める時計はここに置かない（App が読むので、アプリ全体が描き直る）。残り時間を出す UsageMeter が持つ
 */
export function usePlanUsage(provider: ProviderId | undefined) {
  const usage = useKeyedStore(planUsageStore, provider).data;
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    if (!provider) return;
    setRefreshing(true);
    await refreshPlanUsage(provider).finally(() => setRefreshing(false));
  };

  return { usage, refresh, refreshing };
}

/** いくつかの AI のプランの使用枠を引く関数（ステータスバーがどの AI を並べるかを決める。読み込みも頼む） */
export function usePlanUsages(providers: readonly ProviderId[]): (provider: ProviderId) => ProviderUsage | undefined {
  const stateOf = useKeyedStores(planUsageStore, providers);
  return (provider) => stateOf(provider).data;
}

/** 契約プランの表示名（"max" → "Max"） */
export function planLabel(plan: string): string {
  const known: Record<string, string> = { pro: "Pro", max: "Max", team: "Team", enterprise: "Enterprise", free: "Free" };
  return known[plan.toLowerCase()] ?? plan.charAt(0).toUpperCase() + plan.slice(1);
}

/** 使用枠を取得できなかったときの文（見られない理由（ログインしていない・API キーで使っているなど）があれば添える） */
export function usageUnavailableText(usage: ProviderUsage): string {
  const reason = usageErrorOf(usage) ?? usage.message;
  return `プランの使用枠を取得できませんでした${reason ? `（${reason}）` : ""}。`;
}

/** 使用率の段階（70% から注意、90% から警告） */
export function usageLevel(pct: number): "normal" | "warning" | "critical" {
  return pct >= 90 ? "critical" : pct >= 70 ? "warning" : "normal";
}

const PERIOD_LABEL_RE = /^(?:週|\d*日|\d+\s*時間|\d+\s*分)$/;
const EMPTY_SCOPES: ReadonlySet<string> = new Set();
const DENSE_GROUP_THRESHOLD = 3;
const DENSE_METER_THRESHOLD = 5;

const SHORT_SCOPES: Record<string, string> = {
  gemini: "G",
  "claude and gpt": "C&G",
  "claude & gpt": "C&G",
  claude: "C",
};

/** 期間付き・組付きの枠名（「5時間（Gemini）」「週（Fable）」）を期間と組に分ける。それ以外（Copilot の「プレミアムリクエスト（月）」等）は null */
function splitScopedWindow(label: string): { period: string; scope: string } | null {
  const match = /^(.+)（(.+)）$/.exec(label);
  if (!match || !PERIOD_LABEL_RE.test(match[1])) return null;
  const scope = match[2].trim();
  return scope ? { period: match[1], scope } : null;
}

/** 短い表示用の期間表記（「5時間」→「5h」） */
function shortPeriod(period: string): string {
  const hours = /^(\d+)\s*時間$/.exec(period);
  if (hours) return `${hours[1]}h`;
  const minutes = /^(\d+)\s*分$/.exec(period);
  if (minutes) return `${minutes[1]}m`;
  return period;
}

/** 短い表示用の組名（「Gemini」→「G」、「Claude and GPT」→「C&G」） */
function shortScope(scope: string): string {
  const known = SHORT_SCOPES[scope.toLowerCase()];
  if (known) return known;
  const parts = scope.split(/\s+(?:and|&)\s+/i);
  if (parts.length >= 2 && parts.every(Boolean)) return parts.map((p) => p.charAt(0).toUpperCase()).join("&");
  return scope;
}

/** 週以外の期間を含む組（単独モデル別週枠と区別するため、全体から先に集める） */
function nonWeeklyScopesOf(windows: readonly Pick<UsageWindow, "label">[]): ReadonlySet<string> {
  const scopes = new Set<string>();
  for (const w of windows) {
    const scoped = splitScopedWindow(w.label);
    if (scoped && scoped.period !== "週") scopes.add(scoped.scope);
  }
  return scopes;
}

/** 1 行表示用の短い名前と引き継ぐ組名を返す（連続する同組の 2 つ目以降は組名を省く） */
function shortWindowEntry(
  label: string,
  nonWeeklyScopes: ReadonlySet<string>,
  prevScope: string | null,
): { text: string; scope: string | null } {
  const scoped = splitScopedWindow(label);
  if (!scoped) return { text: shortPeriod(label), scope: null };
  const scope = shortScope(scoped.scope);
  const period = shortPeriod(scoped.period);
  if (scoped.period === "週" && scope === scoped.scope && !nonWeeklyScopes.has(scoped.scope)) {
    return { text: scope, scope: null };
  }
  if (prevScope === scoped.scope) return { text: period, scope: scoped.scope };
  return { text: `${scope} ${period}`, scope: scoped.scope };
}

/**
 * 使用枠の名前（ステータスバー・使用状況・チャット欄のコンテキストの詳細・設定で同じ付け方）。
 * - 通常（short = false）: 組・モデル付きの枠（「5時間（Gemini）」「週（Fable）」）は「5時間 · Gemini」「週 · Fable」、ほかはそのまま。
 * - 1 行表示（short = true）: 「N時間」を「Nh」に短縮し、単独のモデル別週枠（「週（Fable）」）はモデル名だけ、それ以外の組付き枠は「G 5h」「G 週」等にする
 */
export function usageWindowLabel(w: Pick<UsageWindow, "label">, short = false): string {
  if (short) return shortWindowEntry(w.label, EMPTY_SCOPES, null).text;
  const scoped = splitScopedWindow(w.label);
  return scoped ? `${scoped.period} · ${scoped.scope}` : w.label;
}

/**
 * ステータスバーの 1 行表示に出す枠に絞る（情報なしの枠を省く）。
 * すべての枠が情報なし（null）のときだけ空にならないよう元の並びをそのまま返す
 */
function inlineUsageWindows<W extends Pick<UsageWindow, "utilization">>(windows: readonly W[]): readonly W[] {
  const active = windows.filter((w) => w.utilization !== null);
  return active.length > 0 ? active : windows;
}

/**
 * ステータスバーの 1 行表示に並べる枠と短い名前を作る。
 * 情報なしの枠を省き、連続する同組は 2 つ目以降の組名を省く（一部の枠が省かれても複数期間の組は期間を消さない）
 */
export function inlineUsageItems<W extends Pick<UsageWindow, "label" | "utilization">>(
  windows: readonly W[],
): Array<{ window: W; shortLabel: string }> {
  const visible = inlineUsageWindows(windows);
  const nonWeeklyScopes = nonWeeklyScopesOf(windows);
  let prevScope: string | null = null;
  return visible.map((window) => {
    const entry = shortWindowEntry(window.label, nonWeeklyScopes, prevScope);
    prevScope = entry.scope;
    return { window, shortLabel: entry.text };
  });
}

function groupInlineWindows(
  group: UsageGroup,
  usageOf: (provider: ProviderId) => ProviderUsage | undefined,
): readonly UsageWindow[] {
  if (group.kind === "plan") {
    const u = usageOf(group.provider);
    return u?.status === "ok" ? inlineUsageWindows(u.windows) : [];
  }
  return group.kind === "service" ? inlineUsageWindows(group.service.windows) : [];
}

/** ステータスバーの使用状況が密か（3 AI 以上、または表示するメーターが 5 つ以上ならバーを常時省く） */
export function isDenseStatusBarUsage(
  groups: readonly UsageGroup[],
  usageOf: (provider: ProviderId) => ProviderUsage | undefined,
): boolean {
  if (groups.length >= DENSE_GROUP_THRESHOLD) return true;
  const meterCount = groups.reduce((sum, g) => sum + groupInlineWindows(g, usageOf).length, 0);
  return meterCount >= DENSE_METER_THRESHOLD;
}

/** CLI のログイン情報の 1 行（"you@example.com ・ Max プラン"）。どちらも分からなければ空 */
export function accountLine(status: { account?: string; plan?: string }): string {
  return [status.account, status.plan && `${planLabel(status.plan)} プラン`].filter(Boolean).join(" ・ ");
}

/** 数値のない枠（まだ始まっていない・今のプランにない）の説明（「Claude から 5時間 の枠の情報が返っていません…」） */
export const idleTextOf = (provider: ProviderId, w: Pick<UsageWindow, "label">): string =>
  `${providerShortName(provider)} から${usageWindowLabel(w)}の枠の情報が返っていません（枠が始まっていないか、今のプランに適用されていません）`;
