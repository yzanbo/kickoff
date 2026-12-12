// settings の画面の API（ほかの機能から読むもの）
export {
  drawnSettingsItems,
  editorKeyLists,
  isSettingsItem,
  projectSettingsSections,
  SETTINGS_SLOTS,
  settingsItems,
  settingsSections,
  settingsSectionsOf,
  settingsSlots,
  settingsWatchers,
  shownInCommon,
} from "./points";
export type { EditorKeyRow, SettingsItemDef, SettingsSectionDef, SettingsSlotDef, SettingsWatcher } from "./points";
export { SettingsItems, SettingsMark, SettingsShown, useRevealSettingsItem } from "./SettingsItems";
export { OpenPlaceField } from "./DisplaySettings";
export { DEFAULT_SETTINGS_SECTION, openSettings, openShortcutRow } from "./openSettings";
export { SHORTCUT_LAYOUT } from "./shortcuts/layout";
