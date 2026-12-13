// projectTrust の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const TRUST_SECTION_NAME = { scope: "project", id: "trust", label: "信頼", words: ["しんらい", "shinrai", "trust", "mcp"] } as const satisfies SettingsSectionName;

/** 「信頼」の節が自分で描く項目（画面の上から順。共通は信頼を決めないので、節ごと共通の設定には出さない） */
export const TRUST_STATE_ITEM_NAME = {
  scope: "project",
  section: "trust",
  id: "projectTrust.state",
  label: "状態",
  words: ["じょうたい", "joutai", "trust state", "status", "しんらいする", "しんらいをとりけす", "revoke", "untrust"],
} as const satisfies SettingsItemName;
export const TRUST_MCP_SERVERS_ITEM_NAME = {
  scope: "project",
  section: "trust",
  id: "projectTrust.mcpServers",
  label: "MCP サーバー",
  words: ["えむしーぴーさーばー", "mcp", "mcp server", "つかう", "つかわない", "わすれる", "forget"],
} as const satisfies SettingsItemName;
export const TRUST_FOUND_ITEM_NAME = {
  scope: "project",
  section: "trust",
  id: "projectTrust.found",
  label: "本体の作業場所で見つけたもの",
  words: ["ほんたいのさぎょうばしょでみつけたもの", "みつけたもの", "mitsuketamono", "found", "hooks", "plugins", "ふっく", "ぷらぐいん"],
} as const satisfies SettingsItemName;
/** プロジェクトの設定の「信頼」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const TRUST_DRAWN_ITEMS: readonly SettingsItemName[] = [TRUST_STATE_ITEM_NAME, TRUST_MCP_SERVERS_ITEM_NAME, TRUST_FOUND_ITEM_NAME];

/** projectTrust の設定の名前の束（画面の並び） */
export const PROJECT_TRUST_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [TRUST_SECTION_NAME],
  items: [...TRUST_DRAWN_ITEMS],
};
