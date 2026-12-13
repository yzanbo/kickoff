// チャットのパネルがアプリの設定に出す欄: 「表示」のタブの列・タブの列の「表示」ボタン
import type { SettingsItemDef } from "@/features/settings/ui";
import { ChatTabRowField, PanelViewButtonField } from "./DisplayFields";
import { TAB_ROW_ITEM_NAME, VIEW_BUTTON_ITEM_NAME } from "@shared/chatPanel/settingsNames";

export const chatPanelDisplayItems: SettingsItemDef[] = [
  { ...TAB_ROW_ITEM_NAME, order: 50, Component: ChatTabRowField },
  { ...VIEW_BUTTON_ITEM_NAME, order: 60, Component: PanelViewButtonField },
];
