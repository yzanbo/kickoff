import "./LinkSettings.css";
import { LINK_OPEN_TARGET_LABELS, LINK_OPEN_TARGETS, type LinkOpenTarget } from "@shared/settings/types";
import type { ExternalBrowserSetting } from "@shared/foundation/ipc";
import { applySettings, useAppSettings } from "@/foundation/ui/settings/appSettings";
import { useExternalBrowser } from "@/foundation/ui/external/externalApps";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import { ChoiceField } from "@/foundation/ui/kit/ChoiceField";
import { Field } from "@/foundation/ui/kit/Field";
import { SelectOptions } from "@/foundation/ui/kit/SelectOptions";
import { CloseButton } from "@/foundation/ui/kit/IconButton";
import { SettingsMark } from "@/features/settings/ui";
import { EXTERNAL_BROWSER_ITEM_NAME, LINK_OPEN_IN_ITEM_NAME, TRUSTED_LINK_DOMAINS_ITEM_NAME } from "@shared/remoteImages/settingsNames";

/**
 * 設定の「リンクと画像」: リンクを開く場所（Kickoff のブラウザ / 外部のブラウザ）・外部のブラウザ（既定のブラウザ → 区切り → この Mac に入っているブラウザ。
 * 選んでいたブラウザが消えたら「入っていません」を添えて残す）と、確かめずに開くドメインの一覧。
 * 外の画像の表示の許可はチャットごと（チャットのメニューの「画像の表示を許可したサイト」）なので、ここには置かない
 */
export function LinkSettings() {
  const settings = useAppSettings().data;
  const browser = useExternalBrowser();
  if (!settings) return null;
  const domains = settings.trusted_link_domains;
  return (
    <section className="section">
      <h2>リンクと画像</h2>
      <div className="form">
        <SettingsMark id={LINK_OPEN_IN_ITEM_NAME.id}>
          <ChoiceField<LinkOpenTarget>
            label={LINK_OPEN_IN_ITEM_NAME.label}
            help="Kickoff の中のリンクを押したときに、いつも開く場所です。⌘ を押しながら押すと、もう一方で開きます。1 回だけほかの場所で開きたいときは、確認の画面かリンクの右クリックで選べます。Kickoff のブラウザは、見ているプロジェクトのツールパネルに新しいタブで開きます（プロジェクトを開いていない画面・別ウィンドウでは外部のブラウザ）。"
            value={settings.link_open_in}
            onChange={(next) => applySettings({ link_open_in: next })}
            options={LINK_OPEN_TARGETS.map((t) => ({ value: t, label: LINK_OPEN_TARGET_LABELS[t] }))}
          />
        </SettingsMark>
        <SettingsMark id={EXTERNAL_BROWSER_ITEM_NAME.id}>
          <Field label={EXTERNAL_BROWSER_ITEM_NAME.label} help="外部のブラウザで開くときと、「外部で開く」のボタンで使うブラウザです。">
            <select value={browser.browser} disabled={!inDesktopApp()} onChange={(e) => browser.setBrowser(e.target.value as ExternalBrowserSetting)}>
              <SelectOptions options={browser.choices.map((b) => ({ value: b.id, label: b.missing ? `${b.label}（入っていません）` : b.label, separator: b.separator }))} />
            </select>
          </Field>
        </SettingsMark>
        <SettingsMark id={TRUSTED_LINK_DOMAINS_ITEM_NAME.id}>
          <Field
            as="div"
            label={TRUSTED_LINK_DOMAINS_ITEM_NAME.label}
            help="外部リンクは開く前に毎回確かめます。確認の画面で「今後確認しない」を選んだドメインがここに並びます。リンクの文字と行き先が違う・URL にユーザー名が入っている・国際化ドメイン名・IP アドレスのリンクは、ここにあっても確かめます。"
          >
            {domains.length === 0 ? (
              <p className="muted small">まだありません。</p>
            ) : (
              <ul className="trusted-domain-list">
                {domains.map((domain) => (
                  <li key={domain}>
                    <span className="trusted-domain">{domain}</span>
                    <CloseButton label={`${domain} を一覧から外す（次から確かめる）`} type="button" iconSize={14} onClick={() => applySettings({ trusted_link_domains: domains.filter((d) => d !== domain) })} />
                  </li>
                ))}
              </ul>
            )}
          </Field>
        </SettingsMark>
        <p className="muted small">返答の中の外の画像は、チャットごとに「（サイト）から画像を表示」を押したサイトのものだけを表示します。許可を外すのは、チャットの右クリックのメニューの「画像の表示を許可したサイト…」か、画像の「URL を見る」からです。</p>
      </div>
    </section>
  );
}
