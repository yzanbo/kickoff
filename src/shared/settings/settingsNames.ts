// 設定の節と項目の名前と探す言葉の形（持ち主の機能が src/shared/<機能>/settingsNames.ts に as const で置き、設定の登録・⌘K・AI の探すツールが同じものを読む）と、
// settings 自身の節と項目の名前
import type { SearchName } from "@shared/foundation/search/searchName";

/** 設定のダイアログ（app = アプリの設定、project = プロジェクトの設定） */
export type SettingsScope = "app" | "project";

/** 設定の節（左の一覧の 1 項目。scope と id で指し、id は同じ scope の中で重ねない） */
export interface SettingsSectionName extends SearchName {
  scope: SettingsScope;
  id: string;
}

/** 設定の項目（節の中の 1 つの欄・まとまり。入る節を scope と section で指す。id は画面の目印と ⌘K の行の鍵で、変えない） */
export interface SettingsItemName extends SearchName {
  id: string;
  scope: SettingsScope;
  section: string;
}

export const DISPLAY_SECTION_NAME = { scope: "app", id: "display", label: "表示", words: ["ひょうじ", "hyouji", "display", "appearance", "みため", "見た目"] } as const satisfies SettingsSectionName;
export const SHORTCUTS_SECTION_NAME = {
  scope: "app",
  id: "shortcuts",
  label: "ショートカット",
  words: ["shootokatto", "shortcut", "shortcuts", "keyboard", "keybinding", "キー", "kii"],
} as const satisfies SettingsSectionName;

export const THEME_ITEM_NAME = {
  scope: "app",
  section: "display",
  id: "settings.theme",
  label: "テーマ",
  words: ["teema", "theme", "ダーク", "ライト", "dark", "light", "いろ", "iro", "色"],
} as const satisfies SettingsItemName;

/** アプリの設定の「表示」のステータスバーの欄（持ち主は殻 src/app だが、殻は src/shared に置き場を持たないので「表示」の持ち主のここに置く） */
export const STATUS_BAR_ITEM_NAME = {
  scope: "app",
  section: "display",
  id: "shell.statusBarMode",
  label: "ステータスバー",
  words: ["suteetasubaa", "status bar", "statusbar"],
} as const satisfies SettingsItemName;

/**
 * 「ショートカット」の節が自分で描く、節の道具の項目（画面の上から順。1 行ずつの操作は項目にしない）。
 * id は節を開いたときの focus にも渡るので、キーの登録の一覧の操作の id（settings.shortcuts など）と重ねない
 */
export const SHORTCUT_EXPORT_ITEM_NAME = {
  scope: "app",
  section: "shortcuts",
  id: "settings.shortcutExport",
  label: "書き出す…",
  words: ["かきだす", "kakidasu", "export", "backup", "ばっくあっぷ", "json"],
} as const satisfies SettingsItemName;
export const SHORTCUT_IMPORT_ITEM_NAME = {
  scope: "app",
  section: "shortcuts",
  id: "settings.shortcutImport",
  label: "読み込む…",
  words: ["よみこむ", "yomikomu", "import", "restore", "json"],
} as const satisfies SettingsItemName;
export const SHORTCUT_SEARCH_ITEM_NAME = {
  scope: "app",
  section: "shortcuts",
  id: "settings.shortcutSearch",
  label: "ショートカットを探す",
  words: ["しょーとかっとをさがす", "さがす", "sagasu", "search", "find", "filter", "けんさく", "kensaku"],
} as const satisfies SettingsItemName;
export const SHORTCUT_RESET_ALL_ITEM_NAME = {
  scope: "app",
  section: "shortcuts",
  id: "settings.shortcutResetAll",
  label: "すべて既定に戻す",
  words: ["すべてきていにもどす", "きていにもどす", "kiteinimodosu", "reset", "reset all", "default", "しょきか"],
} as const satisfies SettingsItemName;
/** 一覧の下に畳んで載せるエディタのまとまり（名前はまとまりの見出しに添える言葉。光るのは初めのまとまり） */
export const EDITOR_KEYS_ITEM_NAME = {
  scope: "app",
  section: "shortcuts",
  id: "settings.editorKeys",
  label: "エディタの専用のキー",
  words: ["えでぃたのせんようのきー", "えでぃた", "editaa", "editor keys", "monaco", "codemirror", "かえられない"],
} as const satisfies SettingsItemName;
