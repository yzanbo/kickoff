import "./UsageDetailsPopover.css";
import type { RefObject } from "react";
import type { ProviderStatus } from "@shared/ai/types";
import type { ProviderUsage } from "@shared/ai/usage";
import { ProviderIcon } from "@/features/ai/ui/provider/ProviderIcon";
import { PAY_PER_USE_LABEL, providerLabel } from "@/features/ai/ui/provider/providerChoice";
import { PlanUsageDetails } from "./PlanUsageDetails";
import { ServiceUsageDetails } from "./ServiceUsageDetails";
import { planLabel } from "./usage";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Popover } from "@/foundation/ui/kit/Popover";
import { groupPlanOf, type UsageGroup } from "./usageGroups";

interface Props {
  /** 押したステータスバーの AI のボタン（その右端にそろえて上に出す） */
  anchor: RefObject<HTMLElement | null>;
  group: UsageGroup;
  usage: ProviderUsage | undefined;
  status: ProviderStatus | undefined;
  refreshing: boolean;
  error?: string;
  /** 見出しの更新（取り直すものがない「使った分の支払い」では出さない） */
  onRefresh?: () => void;
  onClose: () => void;
}

/** 詳細ポップオーバーの見出し（アイコン ＋ 正式名 ＋ プランまたは支払いのバッジ。設定の「使用状況」と同じ並べ方） */
export function UsagePopoverTitle({ group, usage, name }: { group: UsageGroup; usage: ProviderUsage | undefined; name: string }) {
  const plan = groupPlanOf(group, usage);
  return (
    <span className="usage-popover-title">
      <span className="usage-popover-icon" data-provider={group.provider}>
        <ProviderIcon provider={group.provider} size={14} />
      </span>
      <span>{name}</span>
      {plan && <span className="plan-chip tag" data-look="outline">{planLabel(plan)}</span>}
      {group.kind === "pay" && <span className="badge usage-popover-pay">{PAY_PER_USE_LABEL}</span>}
    </span>
  );
}

/**
 * ステータスバーの AI のボタンを押したときに、右下から出るその AI の詳細。見出しはアイコンと正式名とプランのバッジ、中身はプランの枠の AI ならプランの枠（AI が返した枠・上限のあとの支払い・取得時刻）、
 * ほかの AI はサービスの詳細（全使用枠・リセット時刻・アカウント・補足・取得時刻・取得できない理由）。画面は移らない
 */
export function UsageDetailsPopover({ anchor, group, usage, status, refreshing, error, onRefresh, onClose }: Props) {
  const name = providerLabel(group.provider, status);
  return (
    <Popover
      anchor={anchor}
      side="above"
      align="end"
      gap={8}
      portal
      escape="pass"
      title={<UsagePopoverTitle group={group} usage={usage} name={name} />}
      refresh={onRefresh && { label: "使用状況を更新", title: "更新", busy: refreshing, onClick: onRefresh }}
      label={`${name} の使用状況の詳細`}
      className="usage-popover"
      onClose={onClose}
    >
      <GroupDetails group={group} usage={usage} error={error} />
    </Popover>
  );
}

function GroupDetails({ group, usage, error }: { group: UsageGroup; usage: ProviderUsage | undefined; error?: string }) {
  switch (group.kind) {
    case "plan":
      return (
        <>
          <PlanUsageDetails usage={usage} />
          <ErrorText message={error} />
        </>
      );
    case "service":
      return <ServiceUsageDetails service={group.service} error={error} />;
    case "pay":
      return <p className="muted small usage-popover-foot">{group.guide ?? "API キーで動かしています（使った分の支払い。プランの使用枠はありません）"}</p>;
    case "missing":
      return group.service ? (
        <ServiceUsageDetails service={group.service} error={error} />
      ) : (
        <>
          <p className="muted small usage-popover-foot">取得中…</p>
          <ErrorText message={error} />
        </>
      );
  }
}
