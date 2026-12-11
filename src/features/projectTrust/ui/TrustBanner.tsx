import "./TrustBanner.css";
import { Plug, ShieldOff, ShieldQuestion } from "lucide-react";
import { actionLabel, bannerActions, bannerText, trustRequestOf, type TrustAction } from "@shared/projectTrust/banner";
import { noFound, type TrustBanner as Banner } from "@shared/projectTrust/found";
import type { FoundConfig } from "@shared/projectTrust/types";
import { useAction } from "@/foundation/ui/hooks/useAction";
import { cx } from "@/foundation/ui/lib/cx";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Notice } from "@/foundation/ui/kit/Notice";
import { FoundDetails } from "./FoundDetails";
import { sendTrust } from "./trustStores";

const ICONS = { ask: ShieldQuestion, untrusted: ShieldOff, new_mcps: Plug, skipped_mcps: Plug } as const;

/** 「見つけたものを見る」の中身（信頼の帯は作業場所の全部、MCP の帯は帯に並べた MCP だけ） */
const detailsOf = (banner: Banner, found: FoundConfig): FoundConfig => (banner.kind === "new_mcps" || banner.kind === "skipped_mcps" ? { ...noFound(), mcps: banner.mcps } : found);

/**
 * 入力欄の上の信頼の帯（信頼する／しない・信頼していない・増えた MCP を使う／使わない・使わないにした MCP）。
 * 答えるまで送れない帯は、置く側が入力欄の送れない理由（ComposerSend.blocked）にも渡す（useTrustGate）
 */
export function TrustBanner({ projectId, banner, found, providerLabel }: { projectId: number; banner: Banner; found: FoundConfig; providerLabel: string }) {
  const action = useAction<TrustAction>();
  const press = (a: TrustAction) => void action.run(a, () => sendTrust(projectId, trustRequestOf(a, banner, found)));
  const text = bannerText(banner, found, providerLabel);
  const Icon = ICONS[banner.kind];
  return (
    <Notice look="boxed" className="trust-banner" data-kind={banner.kind} role="status">
      <Icon size={14} className="trust-banner-icon" aria-hidden />
      <div className="trust-banner-body">
        <span className="trust-banner-title">{text.title}</span>
        {text.mcps && <span className="trust-banner-mcps">{text.mcps}</span>}
        {text.note && <span className="trust-banner-note">{text.note}</span>}
        <FoundDetails found={detailsOf(banner, found)} />
        <ErrorText message={action.error} />
      </div>
      <span className="trust-banner-actions">
        {bannerActions(banner).map((a, i) => (
          <button key={a} type="button" className={cx("btn", i === 0 && "btn-primary")} data-size="sm" disabled={action.busy !== null} onClick={() => press(a)}>
            {actionLabel(a, banner)}
          </button>
        ))}
      </span>
    </Notice>
  );
}
