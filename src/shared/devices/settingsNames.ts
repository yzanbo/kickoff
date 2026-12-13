// devices の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const MOBILE_SECTION_NAME = { scope: "app", id: "mobile", label: "スマホ連携", words: ["すまほれんけい", "れんけい", "sumaho", "renkei", "mobile", "phone", "pairing", "ペアリング"] } as const satisfies SettingsSectionName;

/** 「スマホ連携」の節が自分で描く項目（画面の上から順） */
export const MOBILE_ENABLED_ITEM_NAME = {
  scope: "app",
  section: "mobile",
  id: "devices.mobileEnabled",
  label: "スマホからつなぐ",
  words: ["sumahokaratsunagu", "つなぐ", "mobile access", "remote access", "enable", "phone"],
} as const satisfies SettingsItemName;
export const OPEN_AT_LOGIN_ITEM_NAME = {
  scope: "app",
  section: "mobile",
  id: "devices.openAtLogin",
  label: "ログイン時に Kickoff を起動する",
  words: ["ろぐいんじにきっくおふをきどうする", "きどう", "kidou", "open at login", "login item", "startup", "じどうきどう"],
} as const satisfies SettingsItemName;
export const TAILSCALE_ITEM_NAME = {
  scope: "app",
  section: "mobile",
  id: "devices.tailscale",
  label: "家の外からつなぐ（Tailscale Serve）",
  words: ["いえのそとからつなぐ", "そとから", "tailscale", "serve", "ts.net", "remote access", "https"],
} as const satisfies SettingsItemName;
export const MOBILE_URL_ITEM_NAME = {
  scope: "app",
  section: "mobile",
  id: "devices.mobileUrl",
  label: "つなぐ先の URL",
  words: ["つなぐさきのゆーあーるえる", "つなぐさき", "tsunagusaki", "mobile url", "url", "qr", "address"],
} as const satisfies SettingsItemName;
export const PAIRING_ITEM_NAME = {
  scope: "app",
  section: "mobile",
  id: "devices.pairing",
  label: "端末をつなぐ",
  words: ["たんまつをつなぐ", "たんまつ", "tanmatsu", "pairing", "pair device", "ぺありんぐ", "qr", "ばんごう"],
} as const satisfies SettingsItemName;
export const PAIRED_DEVICES_ITEM_NAME = {
  scope: "app",
  section: "mobile",
  id: "devices.pairedDevices",
  label: "つないだ端末",
  words: ["つないだたんまつ", "たんまつ", "tanmatsu", "paired devices", "devices", "revoke", "とりけす"],
} as const satisfies SettingsItemName;
/** 「スマホ連携」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const MOBILE_DRAWN_ITEMS: readonly SettingsItemName[] = [
  MOBILE_ENABLED_ITEM_NAME,
  OPEN_AT_LOGIN_ITEM_NAME,
  TAILSCALE_ITEM_NAME,
  MOBILE_URL_ITEM_NAME,
  PAIRING_ITEM_NAME,
  PAIRED_DEVICES_ITEM_NAME,
];
/** アプリの設定の「接続」の欄 */
export const SERVER_STATUS_ITEM_NAME = { scope: "app", section: "connection", id: "devices.server", label: "Kickoff サーバー", words: ["きっくおふさーばー", "saabaa", "server", "kickoff", "core"] } as const satisfies SettingsItemName;

/** devices の設定の名前の束（画面の並び） */
export const DEVICES_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [MOBILE_SECTION_NAME],
  items: [SERVER_STATUS_ITEM_NAME, ...MOBILE_DRAWN_ITEMS],
};
