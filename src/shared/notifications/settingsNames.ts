// notifications の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const NOTIFICATIONS_SECTION_NAME = { scope: "app", id: "notifications", label: "通知", words: ["つうち", "tsuuchi", "notification", "notifications", "sound", "おと", "音"] } as const satisfies SettingsSectionName;

/** 「通知」の節が自分で描く項目（画面の上から順） */
export const DESKTOP_NOTIFY_ITEM_NAME = {
  scope: "app",
  section: "notifications",
  id: "notifications.desktop",
  label: "Mac の通知で知らせる",
  words: ["まっくのつうちでしらせる", "makkunotsuuchideshiraseru", "つうちでしらせる", "まっくのつうち", "tsuuchi", "mac", "desktop notification", "notify", "banner", "ばなー"],
} as const satisfies SettingsItemName;
export const DOCK_BADGE_ITEM_NAME = {
  scope: "app",
  section: "notifications",
  id: "notifications.dockBadge",
  label: "Dock のアイコンに状態の数を出す",
  words: ["どっくのあいこんにじょうたいのかずをだす", "dokkunoaikonnijoutainokazuwodasu", "どっく", "あいこん", "じょうたいのかず", "dokku", "dock", "badge", "icon", "count", "ばっじ"],
} as const satisfies SettingsItemName;
export const TEST_NOTIFY_ITEM_NAME = {
  scope: "app",
  section: "notifications",
  id: "notifications.test",
  label: "テスト通知を送る",
  words: ["てすとつうちをおくる", "tesutotsuuchiwookuru", "てすとつうち", "おくる", "tesuto", "test notification", "macのつうちのせってい", "notification settings", "きょか", "許可"],
} as const satisfies SettingsItemName;
export const MENUBAR_COUNTS_ITEM_NAME = {
  scope: "app",
  section: "notifications",
  id: "notifications.menubarCounts",
  label: "表示する数",
  words: ["ひょうじするかず", "めにゅーばー", "menyuubaa", "menubar", "menu bar", "count", "メニューバー"],
} as const satisfies SettingsItemName;
export const MENUBAR_ORDER_ITEM_NAME = {
  scope: "app",
  section: "notifications",
  id: "notifications.menubarOrder",
  label: "一覧の並べ方",
  words: ["いちらんのならべかた", "ならべかた", "めにゅーばー", "menubar", "menu bar", "order", "sort", "メニューバー"],
} as const satisfies SettingsItemName;
/** 「通知」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const NOTIFICATIONS_DRAWN_ITEMS: readonly SettingsItemName[] = [
  DESKTOP_NOTIFY_ITEM_NAME,
  DOCK_BADGE_ITEM_NAME,
  TEST_NOTIFY_ITEM_NAME,
  MENUBAR_COUNTS_ITEM_NAME,
  MENUBAR_ORDER_ITEM_NAME,
];

/** notifications の設定の名前の束（画面の並び） */
export const NOTIFICATIONS_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [NOTIFICATIONS_SECTION_NAME],
  items: [...NOTIFICATIONS_DRAWN_ITEMS],
};
