// Claude のプランの使用枠の取り方（/usage と同じもの。送らないセッションを一瞬開くだけで、使用枠を消費しない）
import { withTimeout } from "@shared/foundation/time";
import { USAGE_QUERY_TIMEOUT_MS } from "@/features/ai/core/providers/shared/usage";
import { planUsageOf, resolveClaudeExecutable, type SDKControlGetUsageResponse } from "./wire";
import type { UsageWindow } from "@shared/ai/types";
import type { PayAsYouGo, ProviderUsage } from "@shared/ai/usage";
import { realClaudeSdk } from "./sdk";
import { withIdleSession, type IdleSessionDeps } from "./idleSession";

type RawWindow = { utilization: number | null; resets_at: string | null } | null | undefined;

/** accountInfo の表示名で、具体的なプランを表さない語（未知のサブスク = "Claude subscription"・API キー = "Claude API"） */
const NON_PLAN_NAMES = new Set(["api", "subscription"]);

/**
 * accountInfo の表示名（"Claude Ultra" など）からプランの種別（"ultra"）を読む。形が違う・具体的なプラン名でないときは null。
 * /usage の subscription_type は名前を変える前の種別のまま（Ultra でも "max"）なので、表示名のほうを先に見る
 */
export function planOfDisplayName(name: string | null | undefined): string | null {
  const match = /^Claude\s+([A-Za-z]+)$/.exec(name?.trim() ?? "");
  if (!match) return null;
  const plan = match[1].toLowerCase();
  return NON_PLAN_NAMES.has(plan) ? null : plan;
}

/** SDK の /usage 応答を Kickoff の形に変換する（枠は 5 時間・週・モデル別の週の順）。displayName は accountInfo のプランの表示名 */
export function normalizeUsage(res: SDKControlGetUsageResponse, displayName: string | null = null): ProviderUsage {
  const limits = res.rate_limits;
  const win = (key: string, label: string, raw: RawWindow): UsageWindow => ({
    key,
    label,
    utilization: raw?.utilization ?? null,
    resets_at: raw?.resets_at ?? null,
  });
  return {
    provider: "claude",
    status: res.rate_limits_available && limits !== null ? "ok" : "unavailable",
    // API キーなどで種別がない（null）ときは、表示名があってもプランとして出さない
    plan: res.subscription_type === null ? null : (planOfDisplayName(displayName) ?? res.subscription_type),
    account: null,
    windows: [
      win("five_hour", "5時間", limits?.five_hour),
      win("seven_day", "週", limits?.seven_day),
      ...(limits?.model_scoped ?? []).map((m) => win(`model:${m.display_name}`, `週（${m.display_name}）`, m)),
    ],
    notes: [],
    pay_as_you_go: limits?.extra_usage ? extraUsageOf(limits.extra_usage) : null,
    fetched_at: new Date().toISOString(),
  };
}

type RawExtraUsage = NonNullable<NonNullable<SDKControlGetUsageResponse["rate_limits"]>["extra_usage"]>;

/** 追加の使用枠（金額は通貨の最小単位のまま。USD ならセント。いま引かれているかは実行中の知らせで見張りが重ねる） */
function extraUsageOf(raw: RawExtraUsage): PayAsYouGo {
  return {
    enabled: raw.is_enabled,
    unlimited: false,
    balance: null,
    utilization: raw.utilization,
    used: raw.used_credits,
    limit: raw.monthly_limit,
    currency: raw.currency ?? null,
    spending: null,
    checked_at: null,
  };
}

/**
 * プランの使用枠を取る（使用状況の見張りが 1 分ごとと実行のあとに呼ぶ）。
 * 注意: SDK 側で EXPERIMENTAL 扱いの API。形が変わったら normalizeUsage を直す
 */
export async function fetchClaudeUsage(deps: IdleSessionDeps = { query: realClaudeSdk.query, executable: resolveClaudeExecutable() }): Promise<ProviderUsage> {
  return withIdleSession(deps, async (q) => {
    const usage = await withTimeout(planUsageOf(q), USAGE_QUERY_TIMEOUT_MS, "Claude Code が時間内に使用枠を返しませんでした");
    // プランの表示名が取れなくても、使用枠は出す（そのときは /usage の種別で表す）
    const account = await withTimeout(q.accountInfo(), USAGE_QUERY_TIMEOUT_MS, "Claude Code が時間内にアカウントの情報を返しませんでした").catch(() => null);
    return normalizeUsage(usage, account?.subscriptionType ?? null);
  });
}
