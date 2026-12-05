// アプリのメニューと Mac が決めているキー（ショートカットの一覧に見るだけで出す。Kickoff は判定しない）。殻（app/renderer/commands.ts）が keyItems で一覧に入れる。
// アプリのメニューは foundation/desktop/app/appMenu.ts（Electron の既定の役割）の Mac のキー。メニューは画面が使わなかった ⌘ のキーだけを受けるので、
// Kickoff のキーをここと同じにすると、メニューの操作が効かなくなる。Mac のキーは、Mac が先に受けて Kickoff に届かない主なもの
import { EVERYWHERE, fixedKey } from "@/foundation/ui/commands";

/** Mac が先に受けるキーの効く場所 */
const MAC_WIDE = "Mac 全体";

/** アプリのメニュー（アプリ・ファイル・編集・表示・ウィンドウ。編集の「絵文字と記号」は Mac が足す） */
export const appMenuKeys = {
  hide: fixedKey({ id: "app.hide", title: "Kickoff を隠す", keys: "mod+h", where: EVERYWHERE }),
  hideOthers: fixedKey({ id: "app.hideOthers", title: "ほかを隠す", keys: "alt+mod+h", where: EVERYWHERE }),
  quit: fixedKey({ id: "app.quit", title: "Kickoff を終了", keys: "mod+q", where: EVERYWHERE }),
  closeWindow: fixedKey({ id: "app.closeWindow", title: "ウィンドウを閉じる", keys: "mod+w", where: EVERYWHERE }),
  minimize: fixedKey({ id: "app.minimize", title: "しまう", keys: "mod+m", where: EVERYWHERE }),
  fullScreen: fixedKey({ id: "app.fullScreen", title: "フルスクリーンにする・戻す", keys: "ctrl+mod+f", where: EVERYWHERE }),
  undo: fixedKey({ id: "app.undo", title: "取り消す", keys: "mod+z", where: EVERYWHERE }),
  redo: fixedKey({ id: "app.redo", title: "やり直す", keys: "shift+mod+z", where: EVERYWHERE }),
  cut: fixedKey({ id: "app.cut", title: "カット", keys: "mod+x", where: EVERYWHERE }),
  copy: fixedKey({ id: "app.copy", title: "コピー", keys: "mod+c", where: EVERYWHERE }),
  paste: fixedKey({ id: "app.paste", title: "ペースト", keys: "mod+v", where: EVERYWHERE }),
  pasteAndMatchStyle: fixedKey({ id: "app.pasteAndMatchStyle", title: "ペーストしてスタイルを合わせる", keys: "alt+shift+mod+v", where: EVERYWHERE }),
  selectAll: fixedKey({ id: "app.selectAll", title: "すべてを選択", keys: "mod+a", where: EVERYWHERE }),
  emoji: fixedKey({ id: "app.emoji", title: "絵文字と記号", keys: "ctrl+mod+ ", where: EVERYWHERE }),
  reload: fixedKey({ id: "app.reload", title: "読み込み直す", keys: "mod+r", where: EVERYWHERE }),
  forceReload: fixedKey({ id: "app.forceReload", title: "キャッシュを使わずに読み込み直す", keys: "shift+mod+r", where: EVERYWHERE }),
  devTools: fixedKey({ id: "app.devTools", title: "開発者ツールを開く・閉じる", keys: "alt+mod+i", where: EVERYWHERE }),
  actualSize: fixedKey({ id: "app.actualSize", title: "実際のサイズ", keys: "mod+0", where: EVERYWHERE }),
  zoomIn: fixedKey({ id: "app.zoomIn", title: "拡大", keys: "mod++", where: EVERYWHERE }),
  zoomOut: fixedKey({ id: "app.zoomOut", title: "縮小", keys: "mod+-", where: EVERYWHERE }),
};

/** Mac が先に受けるキー（Kickoff に届かない） */
export const macKeys = {
  spotlight: fixedKey({ id: "mac.spotlight", title: "Spotlight で探す", keys: "mod+ ", where: MAC_WIDE }),
  inputSource: fixedKey({ id: "mac.inputSource", title: "入力ソースを切り替える", keys: "ctrl+ ", where: MAC_WIDE }),
  switchApp: fixedKey({ id: "mac.switchApp", title: "アプリを切り替える", keys: "mod+Tab", where: MAC_WIDE }),
  switchWindow: fixedKey({ id: "mac.switchWindow", title: "同じアプリのウィンドウを切り替える", keys: "mod+`", where: MAC_WIDE }),
  /** ⇧ を押すと文字が変わるので、キーの位置で書く */
  screenshot: fixedKey({ id: "mac.screenshot", title: "画面を撮る", keys: ["shift+mod+code:Digit3", "shift+mod+code:Digit4", "shift+mod+code:Digit5"], where: MAC_WIDE }),
  forceQuit: fixedKey({ id: "mac.forceQuit", title: "アプリを強制終了する", keys: "alt+mod+Escape", where: MAC_WIDE }),
  lockScreen: fixedKey({ id: "mac.lockScreen", title: "画面をロックする", keys: "ctrl+mod+q", where: MAC_WIDE }),
  logOut: fixedKey({ id: "mac.logOut", title: "ログアウトする", keys: "shift+mod+q", where: MAC_WIDE }),
};
