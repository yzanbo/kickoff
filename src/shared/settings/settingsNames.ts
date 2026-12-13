// 設定の節と項目の名前と探す言葉の形（持ち主の機能が src/shared/<機能>/settingsNames.ts に as const で置き、設定の登録・⌘K・AI の探すツールが同じものを読む）、
// 機能ごとの名前の束の形、どの置き場で使えるかの絞り方と行に添える文（⌘K と AI の探すツールで同じ）と、settings 自身の節と項目の名前
import type { SearchName } from "@shared/foundation/search/searchName";

/** 設定のダイアログ（app = アプリの設定、project = プロジェクトの設定） */
export type SettingsScope = "app" | "project";

/** 設定の節（左の一覧の 1 項目。scope と id で指し、id は同じ scope の中で重ねない） */
export interface SettingsSectionName extends SearchName {
  scope: SettingsScope;
  id: string;
  /** 共通の設定にも出す（scope が project の節だけ。付けない節は共通では出さない: GitHub・削除） */
  common?: boolean;
}

/** 設定の項目（節の中の 1 つの欄・まとまり。入る節を scope と section で指す。id は画面の目印と ⌘K の行の鍵で、変えない） */
export interface SettingsItemName extends SearchName {
  id: string;
  scope: SettingsScope;
  section: string;
  /** 共通の設定にも出す（scope が project の欄だけ。付けない欄は共通では出さない） */
  common?: boolean;
}

/**
 * 1 つの機能の設定の名前の束（持ち主が settingsNames.ts の末尾に …_SETTINGS_NAMES として置き、AI の探すツールに渡す束 src/app/shared/paletteNames.ts が機能の順に並べる）。
 * 並びは画面の並び（アプリの設定 → プロジェクトの設定。節は左の一覧の順、欄は入る節の順・節の中は上から）で、AI の探すツールは点数が同じものをこの順に出す
 */
export interface FeatureSettingsNames {
  sections: readonly SettingsSectionName[];
  items: readonly SettingsItemName[];
}

/**
 * 共通の設定・画面にも出す項目か（共通では common の印を付けた項目だけ、ほかは全部）。プロジェクトの設定の節・プロジェクトの画面の表・
 * ⌘K の「設定」の行・AI の探すツールが同じ決まりで絞る
 */
export const shownInCommon = (item: { common?: boolean }, common: boolean): boolean => !common || item.common === true;

/** 欄の入る節（同じ scope で id が欄の section のもの。なければ undefined） */
export const sectionOfItem = <S extends SettingsSectionName>(sections: readonly S[], item: Pick<SettingsItemName, "scope" | "section">): S | undefined =>
  sections.find((s) => s.scope === item.scope && s.id === item.section);

/**
 * その置き場で使える設定の節と欄（アプリの設定はいつも。プロジェクトの設定は、共通の設定なら共通にも出すものだけ。欄は入る節が使えるものだけ）。
 * ⌘K の「設定」の行と AI の探すツールが同じ決まりで絞る（並びは渡した順のまま）
 */
export function usableSettings<S extends SettingsSectionName, I extends SettingsItemName>(names: { sections: readonly S[]; items: readonly I[] }, common: boolean): { sections: S[]; items: I[] } {
  const usable = (n: SettingsSectionName | SettingsItemName) => n.scope === "app" || shownInCommon(n, common);
  const sections = names.sections.filter(usable);
  return { sections, items: names.items.filter((i) => usable(i) && sectionOfItem(sections, i) !== undefined) };
}

/** 欄の行に添える文（置き場の呼び名と入る節の名前。置き場の呼び名は ⌘K（「〇〇 の設定」）と AI（「このプロジェクトの設定」）で違うので、呼び手が渡す） */
export const settingsItemHint = (place: string, sectionLabel: string): string => `${place}の「${sectionLabel}」`;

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
/** 「ショートカット」の節が自分で描く項目の並び（画面の上から順。drawnSettingsItems でこの順に登録する） */
export const SHORTCUTS_DRAWN_ITEMS: readonly SettingsItemName[] = [
  SHORTCUT_EXPORT_ITEM_NAME,
  SHORTCUT_IMPORT_ITEM_NAME,
  SHORTCUT_SEARCH_ITEM_NAME,
  SHORTCUT_RESET_ALL_ITEM_NAME,
  EDITOR_KEYS_ITEM_NAME,
];

/** settings の設定の名前の束（画面の並び） */
export const SETTINGS_SETTINGS_NAMES: FeatureSettingsNames = {
  sections: [DISPLAY_SECTION_NAME, SHORTCUTS_SECTION_NAME],
  items: [THEME_ITEM_NAME, STATUS_BAR_ITEM_NAME, ...SHORTCUTS_DRAWN_ITEMS],
};
