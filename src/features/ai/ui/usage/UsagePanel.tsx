import { useAction } from "@/foundation/ui/hooks/useAction";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { statusOf } from "@/features/ai/ui/provider/providerChoice";
import { useProviders } from "@/features/ai/ui/stores/providers";
import { SettingsMark } from "@/features/settings/ui";
import { ServiceUsageDetails } from "./ServiceUsageDetails";
import { refreshServiceUsage, useServiceUsage } from "./serviceUsageStore";
import { USAGE_REFRESH_ITEM_NAME, USAGE_SERVICE_ITEM_NAMES } from "@shared/ai/settingsNames";

/**
 * 設定の「使用状況」: サービスごと（Claude Code・Codex・Gemini・GitHub Copilot・Cursor）の枠。
 * 公式の API だけを使い、見られないサービスは理由を 1 行で出す（入っていない・ログインしていなければ「接続を開く」。対応予定の AI は対応予定であることだけ）。
 * ステータスバーの使用状況と同じ店を読む（どちらで「更新」しても、両方が同じ値と取得時刻になる）
 */
export function UsagePanel() {
  const services = useServiceUsage();
  // 「更新」は押せなくして「更新中…」を出し、失敗を出す（開いている間の取り直しの失敗は店の error）
  const action = useAction<"refresh">();
  // 枠が取れない理由（入っていない・ログインしていない・API キーで使っている）・「接続を開く」・対応予定かを決めるのに、CLI の状態を読む
  const providers = useProviders();

  return (
    <section className="section">
      <div className="section-head">
        <h2>使用状況</h2>
        <SettingsMark id={USAGE_REFRESH_ITEM_NAME.id}>
          <button className="btn" disabled={action.busy !== null} onClick={() => void action.run("refresh", refreshServiceUsage)}>
            {action.busy === "refresh" ? "更新中…" : USAGE_REFRESH_ITEM_NAME.label}
          </button>
        </SettingsMark>
      </div>
      <ErrorText message={action.error ?? services.error} />
      {!services.data ? (
        <p className="muted">取得中…</p>
      ) : (
        <>
          {/* 目印はここ（設定の中）で付ける（サービスのまとまりの部品はステータスバーの詳細と同じ） */}
          {services.data.map((s, i) => (
            <SettingsMark key={s.provider} id={USAGE_SERVICE_ITEM_NAMES[s.provider].id}>
              <ServiceUsageDetails service={s} variant="panel" status={statusOf(providers.data, s.provider)} divided={i > 0} />
            </SettingsMark>
          ))}
          <p className="muted small">開いている間は 1 分ごとに自動で更新します。使用枠の確認には各サービスの公式の機能を使います。</p>
        </>
      )}
    </section>
  );
}
