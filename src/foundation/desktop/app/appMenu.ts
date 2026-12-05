import { app, BrowserWindow, Menu, webContents, type MenuItemConstructorOptions } from "electron";
import { DEVTOOLS_MENU_ID, type AppMenuItemSpec } from "@shared/foundation/ipc";
import { sendEvent, type IpcHandlers } from "@/foundation/desktop/ipc/register";
import { appMenuTemplate, sameMenuItems } from "./appMenuTemplate";

/**
 * アプリのメニュー（並びは appMenuTemplate.ts）。画面の操作の項目（タブを閉じるなど）は画面が setItems で名前といまのキーを渡し、
 * 選ばれた・キーが届いたらピントのあるウィンドウの画面に onRun で知らせる。画面が先にキーを受けるので、メニューに届くのは画面・ページが使わなかったキーだけ
 * （Kickoff のブラウザのページの中で押した ⌘R・⌘W など。ページにピントがあると、画面の keydown には届かない）
 */

interface MenuBase {
  helpItems: MenuItemConstructorOptions[];
  appItems: MenuItemConstructorOptions[];
  /** 「Kickoff の画面を読み込み直す」（そのウィンドウ。ターミナルがあれば止まることを聞いてから） */
  reload(win: BrowserWindow): void;
}

let base: MenuBase | null = null;
/** 画面が渡した、画面の操作の項目（届くまでは空） */
let items: AppMenuItemSpec[] = [];

function build() {
  if (!base) return;
  const { helpItems, appItems, reload } = base;
  const focused = (fn: (win: BrowserWindow) => void) => () => {
    const win = BrowserWindow.getFocusedWindow();
    if (win) fn(win);
  };
  const template = appMenuTemplate({ appName: app.name, appItems, helpItems, items, run: (id) => focused((win) => runItem(win, id))(), reload: focused(reload) });
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** 画面の操作の項目を走らせる: 開発者ツールはメインが開く（画面が固まっていても開けるように）。ほかはそのウィンドウの画面に知らせる */
function runItem(win: BrowserWindow, id: string) {
  if (id === DEVTOOLS_MENU_ID && !pageFocusedIn(win)) return win.webContents.toggleDevTools();
  sendEvent(win.webContents, "appMenu", "onRun", id);
}

/** そのウィンドウの中の Kickoff のブラウザのページ（webview）にピントがあるか（開発者ツールは、画面がそのページのものをボタンと同じ所に出す） */
function pageFocusedIn(win: BrowserWindow): boolean {
  const focused = webContents.getFocusedWebContents();
  return focused !== null && focused.getType() === "webview" && focused.hostWebContents === win.webContents;
}

/** アプリのメニューを置く（起動のとき 1 回。画面の操作の項目は、画面から届くたびに置き直す） */
export function setAppMenu(menu: MenuBase) {
  base = menu;
  build();
}

/** IPC の appMenu（画面の操作の項目を受ける） */
export const appMenuHandlers: IpcHandlers["appMenu"] = {
  setItems: (_e, next) => {
    if (sameMenuItems(items, next)) return;
    items = next;
    build();
  },
};
