// アプリのメニュー（Mac のメニューバー）に画面が置く項目の形（画面 → メイン）。画面の foundation/ui/shell/appMenu.ts が作り、
// メインの foundation/desktop/app/appMenu.ts が日本語の決まった項目と並べる
import type { TapModifier } from "@shared/foundation/doubleTap";

/** 画面の操作を置くメニュー（アプリの名前・ファイル・表示）。決まった項目より上に、渡した順に並べる */
export const APP_MENU_PLACES = ["app", "file", "view"] as const;
export type AppMenuPlace = (typeof APP_MENU_PLACES)[number];

/** 画面の操作の項目 */
export interface AppMenuItemSpec {
  /** キーの登録の一覧の id（選ばれた・キーがメニューに届いたら、ピントのあるウィンドウに onRun でこの id を知らせる） */
  id: string;
  place: AppMenuPlace;
  /** メニューの名前（キーの登録の一覧の項目の名前） */
  label: string;
  /** いまのキーの Electron の書き方（初めのものを項目に出し、ほかは隠した項目で受ける。メニューで受けられるキーがなければ空） */
  accelerators: string[];
  /**
   * 入れ子の文書（Kickoff のブラウザのページ・図・Word などの表示・PDF）にピントがあるとき、文書より先にメインが受けて走らせる
   * （タブを閉じる。文書に取られると閉じられなくなるため）
   */
  first?: true;
}

/**
 * 入れ子の文書が使わなかったキーを画面に戻す、メニューの隠した項目。入れ子の文書で押したキーは画面の keydown に届かず、
 * 文書が使わなければアプリのメニューに届くので、キーの登録の一覧のキーを隠した項目で受けて onPassedKey で画面に返す
 * （画面は、ピントが入れ子の文書にあるときだけ、その要素で押したキーとして扱う）
 */
export interface AppMenuPassKey {
  /** キーの書き方（画面に返すときに、そのまま渡す） */
  combo: string;
  /** Electron のメニューのキーの書き方 */
  accelerator: string;
}

/**
 * 開発者ツールを開く・閉じる項目の id（キーの登録の一覧の項目と同じ）。メインが自分で走らせ（画面が固まっていても開ける）、
 * Kickoff のブラウザのページにピントがあるときだけ画面に知らせて、そのページの開発者ツールにする
 */
export const DEVTOOLS_MENU_ID = "app.devTools";

/**
 * 入れ子の文書（ページ・図など）の中でも Kickoff が文書より先に受ける 2 回押すキー（画面が setItems で渡す）。
 * firstSteps は 2 つ続けるキーの 1 つ目（メニューのキーの書き方）、taps は修飾キー 2 回のキーがある修飾キー（メインが数える）
 */
export interface AppMenuSequenceKeys {
  firstSteps: string[];
  taps: TapModifier[];
}

/** 入れ子の文書の中で押した、2 回押すキーの 1 つ目・2 つ目を待っている間のキー（画面は、その画面で押したキーとして扱う） */
export interface AppMenuSequenceKey {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}
