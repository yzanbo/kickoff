// providerSwitch がアプリの設定の「チャット」に出す欄
import { CONFIRM_DELETE_ITEM_NAME } from "@shared/chat/settingsNames";
import { CONFIRM_PROVIDER_SWITCH_ITEM_NAME } from "@shared/providerSwitch/settingsNames";
import type { SettingsItemDef } from "@/features/settings/ui";
import { ConfirmSwitchField } from "./ConfirmSwitchField";

/** 「チャットを削除する前に確かめる」の直後に出す */
export const providerSwitchConfirmItem: SettingsItemDef = {
  ...CONFIRM_PROVIDER_SWITCH_ITEM_NAME,
  order: 20,
  after: CONFIRM_DELETE_ITEM_NAME.id,
  Component: ConfirmSwitchField,
};
