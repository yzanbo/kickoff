import { paysByCredits, paysOverage, type ProviderUsage } from "@shared/ai/usage";
import { SpendState } from "./SpendState";
import { idleTextOf, usageUnavailableText } from "./usage";
import { UsageFetchedNote } from "./UsageFetchedNote";
import { UsageMeter } from "./UsageMeter";

/**
 * プランの使用枠の詳細（ステータスバーの使用状況の詳細の中に置く）: アカウント・枠（AI が返した並びと数のまま）・上限のあとの支払いの様子
 * （Claude は超過分、Codex はクレジット）・補足と、取得した時刻。取れなければ理由を出す
 */
export function PlanUsageDetails({ usage }: { usage: ProviderUsage | undefined }) {
  if (!usage) return <p className="muted small usage-popover-foot">取得中…</p>;
  if (usage.status !== "ok") return <p className="muted small usage-popover-foot">{usageUnavailableText(usage)}</p>;
  return (
    <div className="usage-popover-body">
      {usage.account && <p className="muted small usage-popover-foot">{usage.account}</p>}
      {usage.windows.length > 0 ? (
        usage.windows.map((w) => <UsageMeter key={w.key} window={w} idleText={idleTextOf(usage.provider, w)} />)
      ) : (
        <p className="muted small usage-popover-foot">使用枠の情報はありません</p>
      )}
      {paysOverage(usage.provider) && <SpendState kind="overage" pay={usage.pay_as_you_go} />}
      {paysByCredits(usage.provider) && usage.pay_as_you_go && <SpendState kind="credits" pay={usage.pay_as_you_go} />}
      {usage.notes.length > 0 && <p className="muted small usage-popover-foot">{usage.notes.join(" ・ ")}</p>}
      <UsageFetchedNote usage={usage} className="usage-popover-foot" />
    </div>
  );
}
