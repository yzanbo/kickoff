// workplaceMove がアプリの設定の「チャット」に出す欄
import { CONFIRM_DELETE_ITEM_NAME } from "@shared/chat/settingsNames";
import { CONFIRM_WORKPLACE_MOVE_ITEM_NAME } from "@shared/workplaceMove/settingsNames";
import type { SettingsItemDef } from "@/features/settings/ui";
import { ConfirmMoveField } from "./ConfirmMoveField";

/** 「チャットを削除する前に確かめる」の直後（providerSwitch の次）に出す */
export const workplaceMoveConfirmItem: SettingsItemDef = {
  ...CONFIRM_WORKPLACE_MOVE_ITEM_NAME,
  order: 30,
  after: CONFIRM_DELETE_ITEM_NAME.id,
  Component: ConfirmMoveField,
};
