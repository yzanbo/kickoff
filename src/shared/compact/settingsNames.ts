// compact の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const COMPACT_SECTION_NAME = { scope: "app", id: "compact", label: "圧縮前・圧縮後指示", words: ["あっしゅくまえあっしゅくごしじ", "あっしゅく", "asshuku", "shiji", "compact", "compaction", "prompt"] } as const satisfies SettingsSectionName;
export const PROJECT_COMPACT_SECTION_NAME = { scope: "project", id: "compact", common: true, label: "圧縮前・圧縮後指示", words: ["あっしゅくまえあっしゅくごしじ", "あっしゅく", "asshuku", "shiji", "compact", "compaction", "prompt"] } as const satisfies SettingsSectionName;
/** アプリの設定の「チャット」の欄 */
export const AUTO_COMPACT_ITEM_NAME = { scope: "app", section: "chats", id: "compact-auto-compact", label: "自動圧縮を始める量", words: ["じどうあっしゅくをはじめるりょう", "じどうあっしゅく", "jidouasshuku", "auto compact", "autocompact", "context"] } as const satisfies SettingsItemName;

/**
 * 「圧縮前・圧縮後指示」の節が自分で描く項目（画面の上から順。アプリの設定はすべてのプロジェクトの指示、プロジェクトの設定はそのプロジェクトの指示で、共通の設定にも出す）。
 * 名前は指示の種類の名前（欄の見出し。チャット欄のメーターの詳細・会話のバッジも同じ名前で呼ぶので、種類の名前 COMPACT_PROMPT_KINDS はここを読む）
 */
export const PRE_COMPACT_PROMPT_ITEM_NAMES = {
  app: {
    scope: "app",
    section: "compact",
    id: "compact.prePrompt",
    label: "圧縮前指示",
    words: ["あっしゅくまえしじ", "asshukumaeshiji", "pre compact", "precompact", "before compact", "すべてのぷろじぇくと", "all projects"],
  },
  project: {
    scope: "project",
    section: "compact",
    id: "compact.projectPrePrompt",
    common: true,
    label: "圧縮前指示",
    words: ["あっしゅくまえしじ", "asshukumaeshiji", "pre compact", "precompact", "before compact", "このぷろじぇくと", "this project"],
  },
} as const satisfies Record<"app" | "project", SettingsItemName>;
export const POST_COMPACT_PROMPT_ITEM_NAMES = {
  app: {
    scope: "app",
    section: "compact",
    id: "compact.postPrompt",
    label: "圧縮後指示",
    words: ["あっしゅくごしじ", "asshukugoshiji", "post compact", "postcompact", "after compact", "すべてのぷろじぇくと", "all projects"],
  },
  project: {
    scope: "project",
    section: "compact",
    id: "compact.projectPostPrompt",
    common: true,
    label: "圧縮後指示",
    words: ["あっしゅくごしじ", "asshukugoshiji", "post compact", "postcompact", "after compact", "このぷろじぇくと", "this project"],
  },
} as const satisfies Record<"app" | "project", SettingsItemName>;
/** アプリの設定の「圧縮前・圧縮後指示」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const COMPACT_DRAWN_ITEMS: readonly SettingsItemName[] = [PRE_COMPACT_PROMPT_ITEM_NAMES.app, POST_COMPACT_PROMPT_ITEM_NAMES.app];
/** プロジェクトの設定の「圧縮前・圧縮後指示」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const PROJECT_COMPACT_DRAWN_ITEMS: readonly SettingsItemName[] = [PRE_COMPACT_PROMPT_ITEM_NAMES.project, POST_COMPACT_PROMPT_ITEM_NAMES.project];

/** compact の設定の名前の束（画面の並び） */
export const COMPACT_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [COMPACT_SECTION_NAME, PROJECT_COMPACT_SECTION_NAME],
  items: [AUTO_COMPACT_ITEM_NAME, ...COMPACT_DRAWN_ITEMS, ...PROJECT_COMPACT_DRAWN_ITEMS],
};
