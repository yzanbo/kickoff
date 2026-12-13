// projects の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const BASIC_SECTION_NAME = { scope: "project", id: "basic", common: true, label: "基本情報", words: ["きほんじょうほう", "kihonjouhou", "basic", "general", "name", "なまえ", "folder", "フォルダ"] } as const satisfies SettingsSectionName;
export const REFERENCES_SECTION_NAME = { scope: "project", id: "refs", common: true, label: "参照資料", words: ["さんしょうしりょう", "sanshoushiryou", "references", "refs", "docs"] } as const satisfies SettingsSectionName;
export const DELETE_SECTION_NAME = { scope: "project", id: "danger", label: "削除", words: ["さくじょ", "sakujo", "delete", "remove"] } as const satisfies SettingsSectionName;

/** プロジェクトの設定の「基本情報」「参照資料」「削除」の節が自分で描く項目（節ごとに画面の上から順。共通の設定に出るのは概要と参照資料の追加だけ） */
export const PROJECT_NAME_ITEM_NAME = {
  scope: "project",
  section: "basic",
  id: "projects.name",
  label: "プロジェクト名",
  words: ["ぷろじぇくとめい", "なまえ", "namae", "project name", "name", "rename"],
} as const satisfies SettingsItemName;
export const PROJECT_DESCRIPTION_ITEM_NAME = {
  scope: "project",
  section: "basic",
  id: "projects.description",
  common: true,
  label: "概要",
  words: ["がいよう", "gaiyou", "description", "summary", "せつめい", "ぷろじぇくとのせつめい"],
} as const satisfies SettingsItemName;
export const PROJECT_FOLDER_ITEM_NAME = {
  scope: "project",
  section: "basic",
  id: "projects.folder",
  label: "プロジェクトフォルダ",
  words: ["purojekutoforuda", "project folder", "repository", "repo", "path", "git"],
} as const satisfies SettingsItemName;
export const PROJECT_ICON_ITEM_NAME = {
  scope: "project",
  section: "basic",
  id: "projects.icon",
  label: "アイコン",
  words: ["aikon", "icon", "image", "がぞう", "emoji", "しるし"],
} as const satisfies SettingsItemName;
export const PROJECT_COLOR_ITEM_NAME = {
  scope: "project",
  section: "basic",
  id: "projects.color",
  label: "色",
  words: ["いろ", "iro", "color", "colour", "hue", "ぷろじぇくとのいろ"],
} as const satisfies SettingsItemName;
export const PROJECT_TAGS_ITEM_NAME = {
  scope: "project",
  section: "basic",
  id: "projects.tags",
  label: "タグ",
  words: ["tagu", "tags", "tag", "label", "らべる", "ぶんるい"],
} as const satisfies SettingsItemName;
export const ADD_REFERENCE_ITEM_NAME = {
  scope: "project",
  section: "refs",
  id: "projects.addReference",
  common: true,
  label: "フォルダ・ファイルを追加",
  words: ["ふぉるだふぁいるをついか", "ついか", "tsuika", "add reference", "references", "さんしょうしりょう", "path"],
} as const satisfies SettingsItemName;
export const DELETE_PROJECT_ITEM_NAME = {
  scope: "project",
  section: "danger",
  id: "projects.delete",
  label: "プロジェクトを削除",
  words: ["ぷろじぇくとをさくじょ", "さくじょ", "sakujo", "delete project", "remove project", "trash", "ごみばこ"],
} as const satisfies SettingsItemName;
/** プロジェクトの設定の「基本情報」「参照資料」「削除」の節が自分で描く項目の並び（節の順・節の中は画面の上から順。drawnSettingsItems でこの順に 1 つの並びとして登録する） */
export const PROJECT_SETTINGS_DRAWN_ITEMS: readonly SettingsItemName[] = [
  PROJECT_NAME_ITEM_NAME,
  PROJECT_DESCRIPTION_ITEM_NAME,
  PROJECT_FOLDER_ITEM_NAME,
  PROJECT_ICON_ITEM_NAME,
  PROJECT_COLOR_ITEM_NAME,
  PROJECT_TAGS_ITEM_NAME,
  ADD_REFERENCE_ITEM_NAME,
  DELETE_PROJECT_ITEM_NAME,
];
/** アプリの設定の「ゴミ箱と整理」の欄 */
export const TRASHED_PROJECTS_ITEM_NAME = { scope: "app", section: "trash", id: "projects-trashed", label: "ゴミ箱のプロジェクト", words: ["ごみばこのぷろじぇくと", "gomibako", "trash", "trashed", "projects"] } as const satisfies SettingsItemName;

/** projects の設定の名前の束（画面の並び） */
export const PROJECTS_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [BASIC_SECTION_NAME, REFERENCES_SECTION_NAME, DELETE_SECTION_NAME],
  items: [TRASHED_PROJECTS_ITEM_NAME, ...PROJECT_SETTINGS_DRAWN_ITEMS],
};
