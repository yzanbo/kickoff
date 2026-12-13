// diagnostics の設定の節と項目の名前と探す言葉（設定の登録・欄の文言・⌘K・AI の探すツールが読む）
import type { FeatureSettingsNames, SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

export const DIAGNOSTICS_SECTION_NAME = { scope: "app", id: "diagnostics", label: "診断", words: ["しんだん", "shindan", "diagnostics", "debug", "log", "logs", "ログ"] } as const satisfies SettingsSectionName;

/** 「診断」の節が自分で描く項目（画面の上から順。記録を取るボタンのほかは、デスクトップアプリで中身が届いてから出る） */
export const RECORD_PERFORMANCE_ITEM_NAME = {
  scope: "app",
  section: "diagnostics",
  id: "diagnostics.record",
  label: "性能の記録を取る（10 秒）",
  words: ["せいのうのきろくをとる", "せいのう", "seinou", "performance", "profile", "record", "おもい", "重い"],
} as const satisfies SettingsItemName;
export const ALWAYS_RECORDED_ITEM_NAME = {
  scope: "app",
  section: "diagnostics",
  id: "diagnostics.alwaysRecorded",
  label: "いつも取っている記録",
  words: ["いつもとっているきろく", "きろく", "kiroku", "stalls", "boot log", "つまり", "きろくのばしょをひらく"],
} as const satisfies SettingsItemName;
export const DIAGNOSTICS_SAVE_DIR_ITEM_NAME = {
  scope: "app",
  section: "diagnostics",
  id: "diagnostics.saveDir",
  label: "保存先",
  words: ["ほぞんさき", "hozonsaki", "save location", "folder", "cpuprofile", "せいのうのきろくのほぞんさき"],
} as const satisfies SettingsItemName;
export const RECENT_RECORDS_ITEM_NAME = {
  scope: "app",
  section: "diagnostics",
  id: "diagnostics.recentRecords",
  label: "最近の記録（新しい順）",
  words: ["さいきんのきろくあたらしいじゅん", "さいきんのきろく", "saikin", "recent records", "history", "profiles"],
} as const satisfies SettingsItemName;
/** 「診断」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const DIAGNOSTICS_DRAWN_ITEMS: readonly SettingsItemName[] = [
  RECORD_PERFORMANCE_ITEM_NAME,
  ALWAYS_RECORDED_ITEM_NAME,
  DIAGNOSTICS_SAVE_DIR_ITEM_NAME,
  RECENT_RECORDS_ITEM_NAME,
];

/** diagnostics の設定の名前の束（画面の並び） */
export const DIAGNOSTICS_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [DIAGNOSTICS_SECTION_NAME],
  items: [...DIAGNOSTICS_DRAWN_ITEMS],
};
