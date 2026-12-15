// providerSwitch がアプリの設定の「チャット」に出す欄
import type { SettingsItemDef } from "@/features/settings/ui";
import { CONFIRM_PROVIDER_SWITCH_ITEM_NAME } from "@shared/providerSwitch/settingsNames";
import { ConfirmSwitchField } from "./ConfirmSwitchField";

/** ChatSettings の CHAT_CONFIRM_ITEMS_ORDER（20）に合わせて削除の確かめの下に出す */
export const providerSwitchConfirmItem: SettingsItemDef = {
  ...CONFIRM_PROVIDER_SWITCH_ITEM_NAME,
  order: 20,
  Component: ConfirmSwitchField,
};
