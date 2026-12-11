import { providerCan } from "@shared/ai/providers";
import type { ProviderStatus } from "@shared/ai/types";
import { PLAN_USAGE_PROVIDERS, type ProviderUsage } from "@shared/ai/usage";
import type { ProviderId } from "@shared/settings/types";
import { paysPerUse, statusOf } from "@/features/ai/ui/provider/providerChoice";

/**
 * ステータスバーの右に並べる AI ごとのまとまり（プランの枠の AI を同時に出す）。
 * - plan: プランの使用枠の AI（Claude・Codex・Gemini。`GET /api/usage?provider=`。枠は AI が返した並びと数のまま）
 * - service: AI ごとの使用状況（`GET /api/usage`）のその AI の枠
 * - pay: API キーで動かす（使った分の支払い。枠はない。guide はその AI が枠を出さない理由と確かめ先）
 * - missing: 前に出しているチャットの AI だが、枠を読めない（読み込み中・取得できない。取得できなかった理由は service に）
 */
export type UsageGroup =
  | { provider: ProviderId; kind: "plan" }
  | { provider: ProviderId; kind: "service"; service: ProviderUsage }
  | { provider: ProviderId; kind: "pay"; guide?: string }
  | { provider: ProviderId; kind: "missing"; service?: ProviderUsage };

/** まとまり（UsageGroup）から表示する契約プラン名（plan は使用枠、service はサービス情報から。pay・missing はなし） */
export function groupPlanOf(group: UsageGroup, usage: ProviderUsage | undefined): string | null {
  if (group.kind === "plan") return usage?.plan ?? null;
  if (group.kind === "service") return group.service.plan ?? null;
  return null;
}

/** 枠を読めなくてもいつも出す AI（Kickoff の既定の AI。ほかのプランの枠の AI は、読めたときと前に出しているときだけ） */
const ALWAYS: readonly ProviderId[] = ["claude"];

/**
 * 並べるまとまりを決める。並びはプランの枠の AI（表の順）、その後ろに前に出しているチャットのほかの AI。
 * プランの枠の AI は、サブスクなら枠を読めたとき（status が ok）にその枠を、API キーで動かすならキーを置いたときに「使った分の支払い」を出す
 * （ログインしていない AI を並べない）。いつも出す AI（Claude）は読めなくても出す。
 * 前に出しているチャットの AI は、枠を読めなくてもチップだけは出す（いま使っている AI の様子が分からないままにしない）。
 * usageOf はその AI の使用状況（プランの枠の AI はその AI の店、ほかは一覧。まだ届いていなければ undefined）
 */
export function usageGroups({ foreground, statuses, usageOf }: {
  foreground: ProviderId | null;
  statuses: readonly ProviderStatus[] | undefined;
  usageOf: (provider: ProviderId) => ProviderUsage | undefined;
}): UsageGroup[] {
  const ids = foreground === null || PLAN_USAGE_PROVIDERS.includes(foreground) ? PLAN_USAGE_PROVIDERS : [...PLAN_USAGE_PROVIDERS, foreground];
  return ids.flatMap((provider): UsageGroup[] => {
    const status = statusOf(statuses, provider);
    const usage = usageOf(provider);
    const shown = ALWAYS.includes(provider) || provider === foreground;
    if (paysPerUse(status) && (shown || status?.has_api_key)) {
      const guide = usage?.status === "unavailable" ? usage.message : undefined;
      return [{ provider, kind: "pay", guide }];
    }
    if (providerCan(provider, "plan_usage")) return shown || usage?.status === "ok" ? [{ provider, kind: "plan" }] : [];
    if (usage?.status === "ok") return [{ provider, kind: "service", service: usage }];
    return provider === foreground ? [{ provider, kind: "missing", service: usage }] : [];
  });
}
