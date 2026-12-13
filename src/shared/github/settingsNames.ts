// github の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const GITHUB_SECTION_NAME = { scope: "project", id: "github", label: "GitHub", words: ["ぎっとはぶ", "github", "pr", "ci", "account", "アカウント"] } as const satisfies SettingsSectionName;

/** プロジェクトの設定の「GitHub」の節が自分で描く項目（画面の上から順。連携先とアカウントは gh から読めてから出る） */
export const GITHUB_REMOTE_ITEM_NAME = {
  scope: "project",
  section: "github",
  id: "github.remote",
  label: "連携先のリポジトリ",
  words: ["れんけいさきのりぽじとり", "れんけいさき", "renkeisaki", "repository", "remote", "upstream", "origin", "fork"],
} as const satisfies SettingsItemName;
export const GITHUB_ACCOUNT_ITEM_NAME = {
  scope: "project",
  section: "github",
  id: "github.account",
  label: "アカウント",
  words: ["akaunto", "account", "github account", "gh auth", "login", "ろぐいん"],
} as const satisfies SettingsItemName;
export const PR_WATCH_ITEM_NAME = {
  scope: "project",
  section: "github",
  id: "github.prWatch",
  label: "ワークツリーの PR を見張る",
  words: ["わーくつりーのぴーあーるをみはる", "みはる", "miharu", "pull request", "pr watch", "merged", "まーじ"],
} as const satisfies SettingsItemName;
export const CI_WATCH_ITEM_NAME = {
  scope: "project",
  section: "github",
  id: "github.ciWatch",
  label: "CI の失敗を知らせる",
  words: ["しーあいのしっぱいをしらせる", "しっぱい", "shippai", "ci", "github actions", "failure", "つうち"],
} as const satisfies SettingsItemName;
/** プロジェクトの設定の「GitHub」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const GITHUB_DRAWN_ITEMS: readonly SettingsItemName[] = [GITHUB_REMOTE_ITEM_NAME, GITHUB_ACCOUNT_ITEM_NAME, PR_WATCH_ITEM_NAME, CI_WATCH_ITEM_NAME];

/** github の設定の名前の束（画面の並び） */
export const GITHUB_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [GITHUB_SECTION_NAME],
  items: [...GITHUB_DRAWN_ITEMS],
};
