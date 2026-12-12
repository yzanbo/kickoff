import { githubStore, providersStore, useGitHubStatus, useProviders } from "@/features/ai/ui/stores/providers";
import { SettingsItems, SettingsMark } from "@/features/settings/ui";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { StatusCard } from "@/foundation/ui/kit/StatusCard";
import { GitHubStatusCard } from "@/features/ai/ui/GitHubStatusCard";
import { PLANNED_BADGE, usePlannedProviders } from "@/features/ai/ui/provider/plannedProviders";
import { ProviderAuthSettings } from "./ProviderAuthSettings";
import { canBrowserLogin, ProviderLoginButton } from "./ProviderLoginButton";
import { ProviderVersion } from "./ProviderVersion";
import { emitConnectionRecheck } from "./connectionRecheck";
import { CONNECTION_CARD_ITEM_NAMES, CONNECTION_RECHECK_ITEM_NAME, GITHUB_CLI_ITEM_NAME, PROVIDER_AUTH_ITEM_NAME } from "@shared/ai/settingsNames";

/**
 * 設定: Kickoff サーバーのカード（devices が settingsItems の「connection」に足す）と、AI エージェントと GitHub の CLI のログイン状態。
 * ステータスバーの接続のチップはつながらないときだけ出すので、つながっている間のサーバーの中身はここで見る
 */
export function ConnectionSettings() {
  // 開くたびに確かめ直す（届くまでは前に確かめた内容を出す）
  const providers = useProviders();
  const github = useGitHubStatus();
  const planned = usePlannedProviders();
  return (
    <section className="section">
      <div className="section-head">
        <h2>接続</h2>
        <SettingsMark id={CONNECTION_RECHECK_ITEM_NAME.id}>
          <button
            className="btn"
            onClick={() => {
              emitConnectionRecheck();
              void providersStore.reload();
              void githubStore.reload();
            }}
          >
            {CONNECTION_RECHECK_ITEM_NAME.label}
          </button>
        </SettingsMark>
      </div>
      <p className="muted small">AI エージェントと GitHub は、Mac にインストールされた各 CLI のログインをそのまま使います（AI は下の「AI のログインの仕方」で API キーにも切り替えられます）。</p>
      {planned.note && <p className="muted small">{planned.note}いまは CLI が入っているかだけを確かめます。</p>}
      <div className="card-grid">
        <SettingsItems scope="app" section="connection" />
        {providers.loading && !providers.data ? (
          <StatusCard title="AI エージェント" ok={undefined} detail="確認中…" />
        ) : (
          providers.data?.map((p) => (
            // 使用状況の「接続を開く」は、このカードを目印で指して開く（描かれたらスクロールして光らせる）
            <SettingsMark key={p.id} id={CONNECTION_CARD_ITEM_NAMES[p.id].id}>
              <StatusCard
                title={CONNECTION_CARD_ITEM_NAMES[p.id].label}
                ok={p.implemented ? p.logged_in : null}
                badge={p.implemented ? undefined : PLANNED_BADGE}
                detail={
                  <>
                    {p.detail}
                    {p.account && <div className="muted small">{p.account}</div>}
                    <ProviderVersion provider={p} />
                    {canBrowserLogin(p) && <ProviderLoginButton provider={p} />}
                  </>
                }
              />
            </SettingsMark>
          ))
        )}
        <SettingsMark id={GITHUB_CLI_ITEM_NAME.id}>
          <GitHubStatusCard github={github} />
        </SettingsMark>
      </div>
      {providers.data && (
        <SettingsMark id={PROVIDER_AUTH_ITEM_NAME.id}>
          <ProviderAuthSettings providers={providers.data} />
        </SettingsMark>
      )}
      <ErrorText message={providers.error} />
    </section>
  );
}
