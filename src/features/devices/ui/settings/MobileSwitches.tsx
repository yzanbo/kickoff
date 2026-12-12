import { BatteryWarning } from "lucide-react";
import { CheckField } from "@/foundation/ui/kit/Field";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { inDesktopApp } from "@/foundation/ui/lib/desktopApp";
import { SettingsMark } from "@/features/settings/ui";
import { MOBILE_ENABLED_ITEM_NAME, OPEN_AT_LOGIN_ITEM_NAME } from "@shared/devices/settingsNames";
import type { useMobileSwitches } from "./useMobileSwitches";

/** スマホからつなぐ・ログイン時に起動の 2 つのスイッチと、その説明（設定の「スマホ連携」のいちばん上） */
export function MobileSwitches({ switches }: { switches: ReturnType<typeof useMobileSwitches> }) {
  const { mobileEnabled, loginItem, onBattery, action, setMobile, setLogin } = switches;
  return (
    <div className="form mobile-switches">
      <SettingsMark id={MOBILE_ENABLED_ITEM_NAME.id}>
        <CheckField
          label={MOBILE_ENABLED_ITEM_NAME.label}
          help="オンのあいだは、端末をつなげて、つないだ端末からこの Mac の Kickoff を使えます。電源につないでいる間は、Mac を眠らせません（画面は消えます）。オフにすると、つないだ端末からも使えなくなります（登録は残り、オンに戻せばそのまま使えます）。"
          checked={mobileEnabled}
          disabled={action.busy !== null}
          onChange={(on) => void setMobile(on)}
        />
      </SettingsMark>
      {mobileEnabled && onBattery && (
        <p className="mobile-battery-note small">
          <BatteryWarning size={14} aria-hidden />
          いまはバッテリーで動いているので、作業中でなければ Mac は眠ることがあります。眠っている間はスマホから届きません。
        </p>
      )}
      <SettingsMark id={OPEN_AT_LOGIN_ITEM_NAME.id}>
        <CheckField
          label={OPEN_AT_LOGIN_ITEM_NAME.label}
          help={
            loginItem?.available === false
              ? loginItem.reason
              : !inDesktopApp()
                ? "Mac のアプリの Kickoff で選べます。"
                : "オフだと、Mac を再起動したあとは Kickoff を開くまでスマホから届きません。オンにすると、ログインしたときに Kickoff を起動します。MacBook はふたを閉じると眠り、その間は届きません（電源と外部ディスプレイをつないでいるときを除く）。"
          }
          checked={loginItem?.openAtLogin ?? false}
          disabled={!loginItem?.available || action.busy !== null}
          onChange={(open) => void setLogin(open)}
        />
      </SettingsMark>
      <ErrorText message={action.error} />
    </div>
  );
}
