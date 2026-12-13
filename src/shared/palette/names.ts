// ⌘K と AI の探すツールが読む、ツールパネルの画面の名前の形と、AI の探すツールに渡す名前の束の形（束ねるのは src/app/shared/paletteNames.ts）
import type { SearchName } from "@shared/foundation/search/searchName";
import type { SettingsItemName, SettingsSectionName } from "@shared/settings/settingsNames";

/** ツールパネルの画面の名前（持ち主の機能が src/shared/<機能>/viewNames.ts に as const で置き、画面の登録もこれを広げて書く） */
export interface ToolViewName extends SearchName {
  /** URL・頼みの画面の名前（"files"・"db" など。変えない） */
  id: string;
  /** 共通の画面にも出す（付けない画面は共通では出さない） */
  common?: boolean;
}

/** AI の探すツールが探す名前（ツールパネルの画面と、設定の節と欄） */
export interface PaletteNames {
  views: readonly ToolViewName[];
  sections: readonly SettingsSectionName[];
  items: readonly SettingsItemName[];
}
