// projects の画面の保存（キーは kickoff:projects:<名前の kebab>。ほかの機能が読むものは ui/index.ts から出す）
import { choice, defineSettings, draftText, family, flag, list, number, single, text } from "@/foundation/ui/storage";
import { PANE_BUTTON_ACTIONS } from "@shared/foundation/paneButton";
import { TOOL_PANEL_POSITIONS } from "./toolPanelPositions";

export const storage = defineSettings("projects", {
  /** プロジェクトごとの、概要の保存していない書きかけ（欄の外を押す・Enter で保存したら消す。保存した文に戻した・プロジェクトを消したら消す。settings/BasicInfo.tsx） */
  descriptionDraft: family(draftText(), { ids: true }),
  /** サイドバーで最後に選んでいたプロジェクトの ID（0 = まだない。⌘N の新しいチャットの作成先にも使う） */
  currentProject: single(number(0), { ids: true }),
  /** プロジェクトの並び順（manual = 手動 / recent = 最近動いた順。初めは最近動いた順） */
  listOrder: choice(["manual", "recent"], "recent"),
  /** プロジェクトのタグでの絞り込み（選んだタグ。"" はタグのないプロジェクト。空なら絞り込まない。サイドバー・全プロジェクトの画面・⌘⇧A で共通） */
  tagFilter: list(),
  // サイドバーのタグの行の並び（ドラッグで並べた順のタグの名前。並べていないタグは後ろに名前順。メニューのタグも同じ順）
  tagOrder: list(),
  /**
   * プロジェクトの画面の見出しの行（名前・設定・ボード / チャットの切り替え・状態ごとの数・一覧のボタン）の出し方（show = 表示 / hover = 上端に寄せたときだけ表示。
   * 非表示はない: ボードとチャットを切り替えるアイコンがこの行にあるため。前に覚えた hide は初めの show に戻る。page/headerMode.ts）
   */
  headerMode: choice(["show", "hover"], "show"),
  /** 画面の見出しのプロジェクトの切り替えに、名前の前のアイコン（印）を出すか（切り替えの右クリックの「アイコンを表示」。全プロジェクトで共通） */
  switcherIcon: flag(true),
  // ここから下のツールパネル・ツールバーの保存のうち、tabOrder・projectChat…・side… はキーが前の名前のまま（キーは名前から作るので、名前を変えると保存した値を引き継げない）
  /** ツールバーの並び（ドラッグで並べ替えた画面の名前の列。空なら初めの並び。toolPanel/toolBarOrder.ts） */
  tabOrder: list(),
  /** 右に置いたときのツールパネルの幅（px。左端のつまみのドラッグ。アプリ全体。toolPanel/useToolPanel.ts） */
  projectChatWidth: number(367),
  /** ツールパネルとツールバーを、チャットパネルのどの辺に置くか（全体で 1 つ。▾ とツールバーの右クリックで選ぶ。toolPanelPositions.ts） */
  toolPanelPosition: choice(TOOL_PANEL_POSITIONS, "right"),
  /** 左に置いたときのツールパネルの幅（px。右端のつまみのドラッグ。大きさは置く位置ごとに覚え、戻すと前の大きさに戻る） */
  toolPanelLeftWidth: number(367),
  /** 上に置いたときのツールパネルの高さ（px。下端のつまみのドラッグ） */
  toolPanelTopHeight: number(320),
  /** 下に置いたとき（狭いウィンドウで左右から下へ移したときも）のツールパネルの高さ（px。上端のつまみのドラッグ） */
  toolPanelBottomHeight: number(320),
  /** ツールパネルを横幅いっぱい（左のサイドバーの右から画面の右端まで）に広げているか（タブの列の左端の切り替え。アプリ全体） */
  projectChatMaximized: flag(),
  /**
   * プロジェクトごとの、ツールパネルで見ている中身（ツールバーで切り替える。画面の表 projectViews の名前。空・置けない画面はブラウザ。
   * メインのウィンドウとツールパネルの別ウィンドウで同じ値を読む。toolPanel/toolView.ts）
   */
  sideView: family(text(), { ids: true }),
  /** ツールパネルの別ウィンドウを、ほかのアプリのウィンドウより前に固定するか（別ウィンドウの上の帯のピン。閉じて開き直しても続ける） */
  sideWindowOnTop: flag(),
  /** ツールパネルの画面だけの別ウィンドウを、ほかのアプリのウィンドウより前に固定するか（画面の名前ごと。別ウィンドウの上の帯のピン） */
  viewWindowOnTop: family(flag()),
  /** 右上のツールパネルのボタンのアイコンを押したときの動き（toggle = 開閉する / window = 別ウィンドウで開く。▾・右クリックのメニューの「既定の動き」。ToolPanelButton。window ならツールバーのアイコンも別ウィンドウで開く） */
  sideButtonAction: choice(PANE_BUTTON_ACTIONS, "toggle"),
});
