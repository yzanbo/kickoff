// remoteImages の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const LINKS_SECTION_NAME = { scope: "app", id: "links", label: "リンクと画像", words: ["りんくとがぞう", "がぞう", "rinku", "gazou", "link", "links", "image", "images"] } as const satisfies SettingsSectionName;

/** 「リンクと画像」の節が自分で描く項目（画面の上から順） */
export const LINK_OPEN_IN_ITEM_NAME = {
  scope: "app",
  section: "links",
  id: "remoteImages.linkOpenIn",
  label: "リンクを開く場所",
  words: ["りんくをひらくばしょ", "ひらくばしょ", "hirakubasho", "open links in", "link", "browser", "kickoff のぶらうざ"],
} as const satisfies SettingsItemName;
export const EXTERNAL_BROWSER_ITEM_NAME = {
  scope: "app",
  section: "links",
  id: "remoteImages.externalBrowser",
  label: "外部のブラウザ",
  words: ["がいぶのぶらうざ", "がいぶ", "gaibu", "burauza", "external browser", "default browser", "chrome", "safari"],
} as const satisfies SettingsItemName;
export const TRUSTED_LINK_DOMAINS_ITEM_NAME = {
  scope: "app",
  section: "links",
  id: "remoteImages.trustedDomains",
  label: "確認せずに開くドメイン",
  words: ["かくにんせずにひらくどめいん", "どめいん", "domein", "trusted domains", "domain", "allowlist", "こんごかくにんしない"],
} as const satisfies SettingsItemName;
/** 「リンクと画像」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const LINKS_DRAWN_ITEMS: readonly SettingsItemName[] = [LINK_OPEN_IN_ITEM_NAME, EXTERNAL_BROWSER_ITEM_NAME, TRUSTED_LINK_DOMAINS_ITEM_NAME];

/** remoteImages の設定の名前の束（画面の並び） */
export const REMOTE_IMAGES_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [LINKS_SECTION_NAME],
  items: [...LINKS_DRAWN_ITEMS],
};
