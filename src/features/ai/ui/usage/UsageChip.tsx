import "./UsageChip.css";
import { providerShortName } from "@shared/ai/providers";
import type { ProviderUsage } from "@shared/ai/usage";
import type { ProviderId } from "@shared/settings/types";
import { ProviderIcon } from "@/features/ai/ui/provider/ProviderIcon";
import { PAY_PER_USE_LABEL } from "@/features/ai/ui/provider/providerChoice";
import { planLabel } from "./usage";
import { groupPlanOf, type UsageGroup } from "./usageGroups";

/** AI のチップに出す文（短い AI 名を基準にし、契約プランが分かれば半角スペースで添える。API キーは短い AI 名に支払いの印を添える） */
export function groupChipText(group: UsageGroup, usage: ProviderUsage | undefined): string {
  const name = providerShortName(group.provider);
  if (group.kind === "pay") return `${name} · ${PAY_PER_USE_LABEL}`;
  const plan = groupPlanOf(group, usage);
  return plan ? `${name} ${planLabel(plan)}` : name;
}

/** AI のチップ（アイコン ＋ 文。Claude と Codex は色でも分ける） */
export function UsageChip({ provider, text }: { provider: ProviderId; text: string }) {
  return (
    <span className="status-bar-usage-chip tag" data-provider={provider}>
      <ProviderIcon provider={provider} size={12} />
      {text}
    </span>
  );
}
