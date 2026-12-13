// trash の設定の節と項目の名前と探す言葉（設定の登録・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const TRASH_SECTION_NAME = { scope: "app", id: "trash", label: "ゴミ箱と整理", words: ["ごみばことせいり", "ごみばこ", "gomibako", "seiri", "trash", "cleanup"] } as const satisfies SettingsSectionName;
/** アプリの設定の「ゴミ箱と整理」の欄 */
export const UNASSIGNED_TRASH_ITEM_NAME = { scope: "app", section: "trash", id: "trash-unassigned", label: "ゴミ箱（プロジェクトのないもの）", words: ["ごみばこぷろじぇくとのないもの", "ごみばこ", "gomibako", "trash", "unassigned"] } as const satisfies SettingsItemName;

/** trash の設定の名前の束（画面の並び） */
export const TRASH_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [TRASH_SECTION_NAME],
  items: [UNASSIGNED_TRASH_ITEM_NAME],
};
