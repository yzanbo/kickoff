// 録音のノートの上の行の下に並べる、気づいてほしい状態の黄色の行（録音が欠ける・自動で止まる・途中で止まった）
import { TriangleAlert } from "lucide-react";
import { Notice } from "@/foundation/ui/kit/Notice";
import { BannerButtons, type RunBannerAction } from "./BannerButtons";
import type { BannerAlert } from "./bannerModel";

export function BannerAlerts({ alerts, run }: { alerts: BannerAlert[]; run: RunBannerAction }) {
  return alerts.map((a) => (
    <Notice key={a.id} look="full" className="meeting-recording-banner" data-tone="warn" role="status">
      <div className="meeting-recording-banner-lead">
        <span className="meeting-recording-banner-mark" aria-hidden>
          <TriangleAlert size={15} />
        </span>
        <div className="meeting-recording-banner-body">
          <div className="meeting-recording-banner-title">{a.title}</div>
          {a.sub && <div className="meeting-recording-banner-sub">{a.sub}</div>}
        </div>
      </div>
      <BannerButtons actions={a.actions} run={run} />
    </Notice>
  ));
}
