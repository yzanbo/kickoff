// アプリのメニューと Mac が決めているキー（ショートカットの一覧に見るだけで出す。Kickoff は判定しない）。殻（app/renderer/commands.ts）が keyItems で一覧に入れる。
// アプリのメニューは foundation/desktop/app/appMenuTemplate.ts の決まった項目（名前とキーはここと同じにする）。メニューは画面が使わなかった ⌘ のキーだけを受けるので、
// Kickoff のキーをここと同じにすると、メニューの操作が効かなくなる。アプリ・ウィンドウを閉じる・隠すキーと Mac のキーは、どの項目にも付けない（reserved）。
// 編集・表示のキーは、どこでも効く操作には付けず、その場所だけのキーには付けられる（その場所ではメニューの代わりに動く。DB の表の ⌘C・画像の ⌘+ と同じ）。
// メニューのうち画面の操作を呼ぶ項目（タブを閉じる ⌘W・取り直す ⌘R・開発者ツール ⌥⌘I など）は、キーの登録の一覧のふつうの項目で変えられる（appMenu.ts）
import { EVERYWHERE, fixedKey, type FixedKey } from "@/foundation/ui/commands";

/** アプリのメニューの項目 */
const menuKey = (entry: Omit<FixedKey, "kind" | "where" | "owner">): FixedKey => fixedKey({ ...entry, where: EVERYWHERE, owner: "アプリのメニュー" });
/** Mac が先に受けて Kickoff に届かないキー */
const macKey = (entry: Omit<FixedKey, "kind" | "where" | "owner" | "reserved">): FixedKey => fixedKey({ ...entry, where: "Mac 全体", owner: "Mac", reserved: true });

/** アプリのメニュー（アプリ・ファイル・編集・表示・ウィンドウ。編集の「絵文字と記号」は Mac が足す） */
export const appMenuKeys = {
  hide: menuKey({ id: "app.hide", title: "Kickoff を隠す", keys: "mod+h", reserved: true }),
  hideOthers: menuKey({ id: "app.hideOthers", title: "ほかを隠す", keys: "alt+mod+code:KeyH", reserved: true }),
  quit: menuKey({ id: "app.quit", title: "Kickoff を終了", keys: "mod+q", reserved: true }),
  closeWindow: menuKey({ id: "app.closeWindow", title: "ウィンドウを閉じる", keys: "shift+mod+w", reserved: true }),
  minimize: menuKey({ id: "app.minimize", title: "しまう", keys: "mod+m", reserved: true }),
  fullScreen: menuKey({ id: "app.fullScreen", title: "フルスクリーンにする・戻す", keys: "ctrl+mod+f", reserved: true }),
  undo: menuKey({ id: "app.undo", title: "取り消す", keys: "mod+z" }),
  redo: menuKey({ id: "app.redo", title: "やり直す", keys: "shift+mod+z" }),
  cut: menuKey({ id: "app.cut", title: "カット", keys: "mod+x" }),
  copy: menuKey({ id: "app.copy", title: "コピー", keys: "mod+c" }),
  paste: menuKey({ id: "app.paste", title: "ペースト", keys: "mod+v" }),
  pasteAndMatchStyle: menuKey({ id: "app.pasteAndMatchStyle", title: "ペーストしてスタイルを合わせる", keys: "alt+shift+mod+code:KeyV" }),
  selectAll: menuKey({ id: "app.selectAll", title: "すべてを選択", keys: "mod+a" }),
  emoji: menuKey({ id: "app.emoji", title: "絵文字と記号", keys: "ctrl+mod+ ", reserved: true }),
  actualSize: menuKey({ id: "app.actualSize", title: "実際のサイズ", keys: "mod+0" }),
  zoomIn: menuKey({ id: "app.zoomIn", title: "拡大", keys: ["mod++", "mod+=", "mod+;"] }),
  zoomOut: menuKey({ id: "app.zoomOut", title: "縮小", keys: "mod+-" }),
};

/** Mac が先に受けるキー（Kickoff に届かない） */
export const macKeys = {
  spotlight: macKey({ id: "mac.spotlight", title: "Spotlight で探す", keys: "mod+ " }),
  finderSearch: macKey({ id: "mac.finderSearch", title: "Finder の検索ウィンドウを開く", keys: "alt+mod+code:Space" }),
  inputSource: macKey({ id: "mac.inputSource", title: "入力ソースを切り替える", keys: ["ctrl+ ", "alt+ctrl+code:Space"] }),
  switchApp: macKey({ id: "mac.switchApp", title: "アプリを切り替える", keys: ["mod+Tab", "shift+mod+Tab"] }),
  switchWindow: macKey({ id: "mac.switchWindow", title: "同じアプリのウィンドウを切り替える", keys: "mod+`" }),
  /** ⇧ を押すと文字が変わるので、キーの位置で書く */
  screenshot: macKey({ id: "mac.screenshot", title: "画面を撮る", keys: ["shift+mod+code:Digit3", "shift+mod+code:Digit4", "shift+mod+code:Digit5"] }),
  missionControl: macKey({ id: "mac.missionControl", title: "Mission Control・アプリのウィンドウを並べる", keys: ["ctrl+ArrowUp", "ctrl+ArrowDown"] }),
  switchSpace: macKey({ id: "mac.switchSpace", title: "左右の操作スペースへ移る", keys: ["ctrl+ArrowLeft", "ctrl+ArrowRight"] }),
  dock: macKey({ id: "mac.dock", title: "Dock を表示する・隠す", keys: "alt+mod+code:KeyD" }),
  /** ⇧/ は「?」が出るので、出た文字で書く（記号のキーは ⇧ を問わない） */
  helpSearch: macKey({ id: "mac.helpSearch", title: "ヘルプのメニューで探す", keys: "mod+?" }),
  keyboardFocus: macKey({ id: "mac.keyboardFocus", title: "キーボードでメニューバー・Dock などを操作する", keys: ["ctrl+F1", "ctrl+F2", "ctrl+F3", "ctrl+F4", "ctrl+F5", "ctrl+F6", "ctrl+F7", "ctrl+F8"] }),
  voiceOver: macKey({ id: "mac.voiceOver", title: "VoiceOver を入にする・切にする", keys: "mod+F5" }),
  accessibility: macKey({ id: "mac.accessibility", title: "アクセシビリティのショートカット", keys: "alt+mod+F5" }),
  forceQuit: macKey({ id: "mac.forceQuit", title: "アプリを強制終了する", keys: "alt+mod+Escape" }),
  lockScreen: macKey({ id: "mac.lockScreen", title: "画面をロックする", keys: "ctrl+mod+q" }),
  logOut: macKey({ id: "mac.logOut", title: "ログアウトする", keys: "shift+mod+q" }),
};
