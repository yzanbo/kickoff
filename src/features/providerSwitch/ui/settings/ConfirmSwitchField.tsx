// providerSwitch がアプリの設定の「チャット」に出す欄
import { CONFIRM_PROVIDER_SWITCH_ITEM_NAME } from "@shared/providerSwitch/settingsNames";
import { SettingCheckField } from "@/foundation/ui/kit/Field";
import { storage } from "@/features/providerSwitch/ui/storage";

/** チャットの AI を切り替える前に確かめる */
export function ConfirmSwitchField() {
  return (
    <SettingCheckField
      setting={storage.settings.confirmSwitch}
      label={CONFIRM_PROVIDER_SWITCH_ITEM_NAME.label}
      help="切ると、チャットの入力欄から AI を選んだときに確かめずすぐ切り替えます。確かめのダイアログの「次回以降表示しない」でも切れます。"
    />
  );
}
