import "./ServiceUsageDetails.css";
import { providerCan } from "@shared/ai/providers";
import type { ProviderStatus } from "@shared/ai/types";
import type { ProviderUsage } from "@shared/ai/usage";
import { PROVIDER_LABELS } from "@shared/settings/types";
import { formatClock } from "@/foundation/ui/lib/time";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { StatusDot, toneOf } from "@/foundation/ui/kit/StatusDot";
import { PLANNED_BADGE } from "@/features/ai/ui/provider/plannedProviders";
import { idleTextOf, planLabel } from "./usage";
import { UsageFetchedNote } from "./UsageFetchedNote";
import { UsageMeter } from "./UsageMeter";
import { servicePanelView } from "./servicePanelModel";
import { openConnectionFor } from "@/features/ai/ui/connectionFocus";

interface Props {
  service: ProviderUsage;
  /** popover = 下の帯の詳細の中身（既定）、panel = 設定の「使用状況」のサービスの 1 まとまり */
  variant?: "popover" | "panel";
  /** 取り直しの失敗（popover だけ。更新に失敗しても直前の枠は残す） */
  error?: string;
  /** Kickoff のチャットで使うのは今後の対応予定の AI（panel だけ） */
  planned?: boolean;
  /** その AI の CLI の状態とログインの仕方（panel だけ。まだ届いていなければ省く） */
  status?: ProviderStatus;
}

/** サービスごとの使用状況（枠・アカウント・補足と、取得できない理由。取り直しに失敗しても直前の枠は残す） */
export function ServiceUsageDetails({ service, variant = "popover", error, planned = false, status }: Props) {
  return variant === "panel" ? <ServicePanel service={service} planned={planned} status={status} /> : <ServicePopover service={service} error={error} />;
}

/** 下の帯の詳細の中身（プランの枠でない AI。プランの使用枠の AI は PlanUsageDetails） */
function ServicePopover({ service, error }: { service: ProviderUsage; error?: string }) {
  return (
    <div className="usage-popover-body">
      {service.account && <p className="muted small usage-popover-foot">{service.account}</p>}
      {service.status === "ok" && (
        service.windows.length > 0 ? service.windows.map((window) => (
          <UsageMeter key={window.key} window={window} />
        )) : <p className="muted small usage-popover-foot">使用枠の情報はありません</p>
      )}
      {service.notes.length > 0 && <p className="muted small usage-popover-foot">{service.notes.join(" ・ ")}</p>}
      {service.message && (service.status === "error"
        ? <ErrorText message={service.message} />
        : <p className="muted small usage-popover-foot">{service.message}</p>)}
      <ErrorText message={error} />
      <UsageFetchedNote usage={service} className="usage-popover-foot" />
    </div>
  );
}

/** 設定の「使用状況」の 1 つのサービス: 名前・プラン・アカウントと、枠のメーター（見られなければ理由） */
function ServicePanel({ service, planned, status }: { service: ProviderUsage; planned: boolean; status: ProviderStatus | undefined }) {
  const s = servicePanelView(service, status, planned);
  // 数値のない枠の説明は、プランの使用枠の AI だけ（まだ始まっていない・今のプランにない）
  const plan = providerCan(service.provider, "plan_usage");
  const label = PROVIDER_LABELS[service.provider];
  return (
    <div className="usage-service">
      <div className="usage-service-head">
        <StatusDot tone={toneOf(s.status === "ok" ? true : s.status === "error" ? false : null)} />
        <h3>{label}</h3>
        {planned && <span className="badge">{PLANNED_BADGE}</span>}
        {s.plan && <span className="plan-chip tag" data-look="outline">{planLabel(s.plan)}</span>}
        {s.account && <span className="muted small usage-service-account">{s.account}</span>}
        {s.status === "ok" && <span className="muted small usage-service-time">{formatClock(service.fetched_at)} 時点</span>}
      </div>
      {s.status === "ok" && s.windows.length > 0 && (
        <div className="card-grid">
          {s.windows.map((w) => (
            <div className="card" key={w.key}>
              <UsageMeter window={w} idleText={plan ? idleTextOf(service.provider, w) : undefined} />
            </div>
          ))}
        </div>
      )}
      {planned && <p className="muted small">Kickoff のチャットで {label} を使えるようにするのは、今後の対応予定です。</p>}
      {s.notes.length > 0 && <p className="muted small">{s.notes.join(" ・ ")}</p>}
      {s.message && (s.status === "error" ? <ErrorText message={s.message} /> : (
        <p className="muted small usage-service-reason">
          {s.message}
          {s.connect && (
            <button type="button" className="btn" data-size="sm" onClick={() => openConnectionFor(service.provider)}>
              接続を開く
            </button>
          )}
        </p>
      ))}
    </div>
  );
}
