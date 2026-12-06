// 画面がコアに知らせる、いまのショートカットの一覧の形（AI の list_shortcuts が読む。コアは覚えるだけで保存しない）。
// キーは画面の表示と同じ書き方（「⇧⌘U」。Mac の記号）

/** 一覧の 1 行（並びは設定の「ショートカット」の欄と同じ） */
export interface ShortcutReportRow {
  /** まとまりの名前（設定の「ショートカット」の欄の見出し） */
  group: string;
  title: string;
  /** 効く場所（「どこでも」「チャット欄」など） */
  where: string;
  /** いまのキーのチップ（1〜9 をまとめた項目は「⌃1〜⌃9」。なければ空 = キーなし） */
  keys: string[];
  /** いまのキーを 1 つずつ（キーで絞るときに比べる。1〜9 をまとめた項目も 1 つずつ） */
  each_keys: string[];
  /** 既定のキーのチップ（変えた行だけ。変えていなければ空） */
  default_keys: string[];
  /** 既定のキーから変えた */
  changed: boolean;
  /** 利用者が変えられる（変えられないキーは見るだけ） */
  changeable: boolean;
}

/** 知らせる本文（いつも全部の行。前の知らせを置き換える） */
export interface ShortcutsReportBody {
  rows: ShortcutReportRow[];
}

/** 知らせる行の数の上限（キーの登録の一覧の項目の数より十分に多く） */
export const SHORTCUT_REPORT_MAX_ROWS = 2000;
