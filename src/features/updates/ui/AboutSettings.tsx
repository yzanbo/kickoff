import { RefreshCw } from "lucide-react";
import { applySettings, useAppSettings } from "@/foundation/ui/settings/appSettings";
import { useCell } from "@/foundation/ui/store/cell";
import { Field } from "@/foundation/ui/kit/Field";
import { SwitchField } from "@/foundation/ui/kit/ChoiceField";
import { buildLabel } from "@shared/updates/buildLabel";
import { RELEASES_URL } from "@shared/updates/distribution";
import { checkDisabled } from "@shared/updates/state";
import { APP_VERSION_ITEM_NAME, AUTO_CHECK_UPDATES_ITEM_NAME, CHECK_UPDATES_ITEM_NAME } from "@shared/updates/settingsNames";
import { SettingsMark } from "@/features/settings/ui";
import { updatesNative } from "./native";
import { updatesCell } from "./updatesStore";

/**
 * Kickoff について: バージョン・ビルド番号・短い SHA・作り方（手元ビルドか）と、新しいバージョンを確かめる設定。
 * ブラウザで開いた画面には出さない（Mac のアプリのバージョンを知らないため）
 */
export function AboutSettings() {
  const snapshot = useCell(updatesCell);
  const settings = useAppSettings().data;
  const busy = snapshot !== null && checkDisabled(snapshot.state);
  return (
    <section className="section">
      <h2>Kickoff について</h2>
      <div className="form">
        {snapshot ? (
          <SettingsMark id={APP_VERSION_ITEM_NAME.id}>
            <Field as="div" label={APP_VERSION_ITEM_NAME.label} help="ビルド番号はコミットの数です。手元ビルドは npm run install-app で作ったもので、配ったものと同じ番号でも中身が新しいことがあります。">
              <span>{buildLabel(snapshot.build)}</span>
            </Field>
          </SettingsMark>
        ) : (
          <p className="muted small">バージョンはデスクトップアプリでだけ出します</p>
        )}
        {snapshot?.supported && settings && (
          <SettingsMark id={AUTO_CHECK_UPDATES_ITEM_NAME.id}>
            <SwitchField
              label={AUTO_CHECK_UPDATES_ITEM_NAME.label}
              help="起動して少しあとと 1 時間ごとに確かめ、見つけたら裏でダウンロードして、左下の ⚙ に印を付けます。切っても、メニューの「Kickoff → アップデートを確認…」と下のボタンからは確かめられます。"
              checked={settings.auto_check_updates}
              onChange={(on) => applySettings({ auto_check_updates: on })}
              onLabel="確かめる"
              offLabel="確かめない"
            />
          </SettingsMark>
        )}
        {snapshot?.supported && (
          <SettingsMark id={CHECK_UPDATES_ITEM_NAME.id}>
            <div>
              <button type="button" className="btn" disabled={busy} onClick={updatesNative.check}>
                <RefreshCw size={14} aria-hidden />
                {CHECK_UPDATES_ITEM_NAME.label}
              </button>
            </div>
          </SettingsMark>
        )}
        {snapshot && !snapshot.supported && (
          <p className="muted small">
            このアプリ（開発版・印鑑なしの手元ビルド）は新しいバージョンを確かめません。配ったアプリは{" "}
            <button type="button" className="link-button" onClick={() => updatesNative.openPage(RELEASES_URL)}>
              GitHub の Releases
            </button>{" "}
            から入れてください。
          </p>
        )}
      </div>
    </section>
  );
}
