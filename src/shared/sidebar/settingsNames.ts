// sidebar の設定の節と項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const SIDEBAR_SECTION_NAME = { scope: "app", id: "sidebar", label: "サイドバー", words: ["saidobaa", "sidebar", "view", "ビュー"] } as const satisfies SettingsSectionName;
/** アプリの設定の「表示」の欄 */
export const NAV_ROWS_ITEM_NAME = { scope: "app", section: "display", id: "sidebar.navRows", label: "サイドバーの上に表示する行", words: ["さいどばーのうえにひょうじするぎょう", "うえのぎょう", "uenogyou", "sidebar", "nav", "rows"] } as const satisfies SettingsItemName;
