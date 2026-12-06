import "./FooterUsage.css";
import { Fragment } from "react";
import { providerCan } from "@shared/ai/providers";
import type { ProviderStatus, UsageWindow } from "@shared/ai/types";
import { PLAN_USAGE_PROVIDERS, paysByCredits, paysOverage, type ProviderUsage } from "@shared/ai/usage";
import type { ProviderId } from "@shared/settings/types";
import { useForegroundProvider } from "@/features/ai/ui/provider/chatProvider";
import { providerLabel, statusOf } from "@/features/ai/ui/provider/providerChoice";
import { idleTextOf, inlineUsageItems, isDenseFooterUsage, usePlanUsage, usePlanUsages } from "./usage";
import { UsageMeter } from "./UsageMeter";
import { refreshServiceUsage, useServiceUsage } from "./serviceUsageStore";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { cx } from "@/foundation/ui/lib/cx";
import { useProviders } from "@/features/ai/ui/stores/providers";
import { usePopover } from "@/foundation/ui/kit/Popover";
import { groupChipText, UsageChip } from "./UsageChip";
import { CodexCreditsBadge, OverageBadge, useOverageToast } from "./OverageBadge";
import { UsageDetailsPopover } from "./UsageDetailsPopover";
import { usageGroups, type UsageGroup } from "./usageGroups";

/** 上限のあとの支払いの知らせに使う AI（超過分は Claude・クレジットは Codex） */
const OVERAGE_PROVIDER = PLAN_USAGE_PROVIDERS.find(paysOverage);
const CREDITS_PROVIDER = PLAN_USAGE_PROVIDERS.find(paysByCredits);

/**
 * 下の帯の右の使用状況。プランの枠の AI（Claude・Codex・Gemini。と、前に出しているチャットのほかの AI）を、AI ごとのまとまり（チップ ＋ 枠のメーター）で並べる。
 * まとまりごとに別のボタンで、押すとその AI の詳細を開く
 */
export function FooterUsage() {
  const foreground = useForegroundProvider();
  const statuses = useProviders({ active: false }).data;
  const services = useServiceUsage();
  const planOf = usePlanUsages(PLAN_USAGE_PROVIDERS);
  // プランの枠の AI はその AI の店（まだ届いていなければ一覧）、ほかの AI は一覧の分
  const listed = (id: ProviderId) => services.data?.find((s) => s.provider === id);
  const usageOf = (id: ProviderId) => (providerCan(id, "plan_usage") ? (planOf(id) ?? listed(id)) : listed(id));
  const groups = usageGroups({ foreground, statuses, usageOf });
  // 描画する PlanMeters と同じ planOf で数える（未取得の瞬間も表示と判定をそろえるため）
  const dense = isDenseFooterUsage(groups, planOf);
  useOverageToast(OVERAGE_PROVIDER && planOf(OVERAGE_PROVIDER)?.pay_as_you_go, CREDITS_PROVIDER && planOf(CREDITS_PROVIDER)?.pay_as_you_go);
  return (
    <span className="footer-usages" data-dense={dense ? "" : undefined}>
      {groups.map((g, i) => (
        <Fragment key={g.provider}>
          {i > 0 && <span className="footer-usage-sep" aria-hidden />}
          <UsageGroupButton
            group={g}
            status={statusOf(statuses, g.provider)}
            loading={services.loading}
            loadError={services.error}
          />
        </Fragment>
      ))}
    </span>
  );
}

/**
 * 1 つの AI のボタン（チップと枠のメーター）と、押すと上に開くその AI の詳細。詳細の更新は、その AI の分だけ取り直す
 * （プランの枠の AI はその AI の枠だけ、ほかはすべての AI の使用状況を `POST /api/usage/refresh` で）
 */
function UsageGroupButton({ group, status, loading, loadError }: {
  group: UsageGroup;
  status: ProviderStatus | undefined;
  loading: boolean;
  loadError: string | undefined;
}) {
  const { anchor, ...detail } = usePopover();
  const action = useAction<"refresh">();
  const name = providerLabel(group.provider, status);
  const plan = group.kind === "plan";
  const planUsage = usePlanUsage(plan ? group.provider : undefined);
  const refresh = () => action.run("refresh", plan ? planUsage.refresh : refreshServiceUsage);
  return (
    <>
      <button
        type="button"
        ref={anchor}
        className={cx("footer-usage", detail.open && "active")}
        title={`${name} の使用状況の詳細`}
        aria-label={`${name} の使用状況の詳細`}
        aria-haspopup="dialog"
        aria-expanded={detail.open}
        onClick={detail.toggle}
      >
        <UsageGroupInline group={group} usage={planUsage.usage} status={status} loading={loading} />
      </button>
      {detail.open && (
        <UsageDetailsPopover
          anchor={anchor}
          group={group}
          usage={planUsage.usage}
          status={status}
          refreshing={action.busy !== null || (plan ? planUsage.refreshing : loading)}
          error={action.error ?? (plan ? undefined : loadError)}
          onRefresh={group.kind === "pay" ? undefined : () => void refresh()}
          onClose={detail.close}
        />
      )}
    </>
  );
}

/** ボタンの中身（チップと、枠ごとの短いメーター。リセットまでの時間は乗せたときの説明に） */
function UsageGroupInline({ group, usage, status, loading }: {
  group: UsageGroup;
  usage: ProviderUsage | undefined;
  status: ProviderStatus | undefined;
  loading: boolean;
}) {
  const chip = <UsageChip provider={group.provider} text={groupChipText(group, usage, status)} />;
  const meters = (() => {
    switch (group.kind) {
      case "plan":
        if (!usage) return <span className="muted">取得中…</span>;
        if (usage.status !== "ok") return <span className="muted">取得できません</span>;
        return <PlanMeters usage={usage} />;
      case "service":
        return <InlineMeters windows={group.service.windows} />;
      case "pay":
        return null;
      case "missing":
        return <span className="muted">{!group.service && loading ? "取得中…" : "取得できません"}</span>;
    }
  })();
  return (
    <>
      {chip}
      {meters}
    </>
  );
}

/**
 * プランの使用枠のチップの横（上限のあとの支払いの印（超過分・クレジット）と、枠の短いメーター）。情報なしの枠は詳細に譲り、
 * 全枠が情報なしのときだけそのまま出す。モデルの週枠・組付き枠の短縮は inlineUsageItems に任せる
 */
function PlanMeters({ usage }: { usage: ProviderUsage }) {
  return (
    <>
      {paysOverage(usage.provider) && <OverageBadge pay={usage.pay_as_you_go} />}
      {paysByCredits(usage.provider) && <CodexCreditsBadge pay={usage.pay_as_you_go} />}
      <InlineMeters windows={usage.windows} idleTextOfWindow={(w) => idleTextOf(usage.provider, w)} />
    </>
  );
}

/** 1 行表示のメーター列（情報なしの枠を省き、連続する同組の組名を省いた短いラベルを付ける） */
function InlineMeters({ windows, idleTextOfWindow }: { windows: readonly UsageWindow[]; idleTextOfWindow?: (w: UsageWindow) => string }) {
  return (
    <>
      {inlineUsageItems(windows).map(({ window: w, shortLabel }) => (
        <UsageMeter key={w.key} window={w} inline shortLabel={shortLabel} idleText={idleTextOfWindow?.(w)} />
      ))}
    </>
  );
}
