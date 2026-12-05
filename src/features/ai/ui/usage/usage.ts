import { useState } from "react";
import { PROVIDERS } from "@shared/ai/providers";
import type { UsageWindow } from "@shared/ai/types";
import { usageErrorOf, type ProviderUsage } from "@shared/ai/usage";
import { PROVIDER_LABELS, type ProviderId } from "@shared/settings/types";
import { planUsageStore, refreshPlanUsage } from "@/features/ai/ui/stores/usage";
import { useKeyedStore, useKeyedStores } from "@/foundation/ui/store/useStore";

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

/** いくつかの AI のプランの使用枠を引く関数（下の帯がどの AI を並べるかを決める。読み込みも頼む） */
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

/** モデル別の週枠（「週（Fable）」）なら、そのモデル名 */
export function weeklyModel(label: string): string | undefined {
  return /^週（(.+)）$/.exec(label)?.[1];
}

/**
 * 使用枠の名前（下の帯・使用状況・チャット欄のコンテキストの詳細・設定で同じ付け方）: モデル別の週枠（「週（Fable）」）は「週 · Fable」、
 * ほかはそのまま（「5時間」「週」）。short（下の帯の 1 行表示）では、モデル別の週枠をモデル名だけ（「Fable」）にする
 */
export function usageWindowLabel(w: Pick<UsageWindow, "label">, short = false): string {
  const model = weeklyModel(w.label);
  if (!model) return w.label;
  return short ? model : `週 · ${model}`;
}

/** CLI のログイン情報の 1 行（"you@example.com ・ Max プラン"）。どちらも分からなければ空 */
export function accountLine(status: { account?: string; plan?: string }): string {
  return [status.account, status.plan && `${planLabel(status.plan)} プラン`].filter(Boolean).join(" ・ ");
}

/** 数値のない枠（まだ始まっていない・今のプランにない）の説明（「Claude から 5時間 の枠の情報が返っていません…」） */
export const idleTextOf = (provider: ProviderId, w: Pick<UsageWindow, "label">): string =>
  `${PROVIDERS[provider].short ?? PROVIDER_LABELS[provider]} から${usageWindowLabel(w)}の枠の情報が返っていません（枠が始まっていないか、今のプランに適用されていません）`;
