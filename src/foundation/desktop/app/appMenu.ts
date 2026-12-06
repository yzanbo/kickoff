import { app, BrowserWindow, Menu, webContents, type Input, type MenuItemConstructorOptions, type WebContents } from "electron";
import { createDoubleTap, pointerTapKey, type TapModifier } from "@shared/foundation/doubleTap";
import { DEVTOOLS_MENU_ID, type AppMenuItemSpec, type AppMenuPassKey } from "@shared/foundation/ipc";
import { sendEvent, type IpcHandlers } from "@/foundation/desktop/ipc/register";
import { appMenuTemplate, sameMenuItems } from "./appMenuTemplate";
import { firstKeyOf, type FirstKey } from "./firstKeys";
import { createRendererLifetimeWatcher } from "./rendererLifetime";
import { tapKeyOfInput, waitedKeyOf } from "./sequenceKeys";

/**
 * アプリのメニュー（並びは appMenuTemplate.ts）。画面の操作の項目（タブを閉じるなど）は画面が setItems で名前といまのキーを渡し、
 * 選ばれた・キーが届いたらピントのあるウィンドウの画面に onRun で知らせる。画面が先にキーを受けるので、メニューに届くのは画面・ページが使わなかったキーだけ
 * （Kickoff のブラウザのページの中で押した ⌘R・⌘W など。ページにピントがあると、画面の keydown には届かない）。F キー・矢印などの Fn の印のキーは、
 * 合う項目（隠した項目も）があれば Chromium が画面より先にメニューへ渡す。
 * 入れ子の文書（ブラウザのページ・図など）が使わなかったキーは、画面が渡した戻すキーの隠した項目で受けて onPassedKey で返す。
 * タブ・ウィンドウを閉じる・終了のキーと、2 つ続けるキーの 2 つ目を待っている間のキーは、入れ子の文書にピントがあるときは文書より先に受ける（watchFirstKeys）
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
/** 画面が渡した、入れ子の文書から戻すキー（届くまでは空） */
let passKeys: AppMenuPassKey[] = [];
/** 画面が渡した、修飾キー 2 回のキーがある修飾キー（届くまでは空） */
let taps: TapModifier[] = [];
/** 2 つ続けるキーの 2 つ目を待っている画面（ウィンドウの画面。本体と別ウィンドウが同時に待てるので画面ごと） */
const waitingHosts = new WeakSet<WebContents>();
/** 待っている間に読み込み直す・落ちる・閉じた画面は、待つのをやめたと知らせないので外す（新しい画面は待っていない状態から始まる） */
const watchWaitingHost = createRendererLifetimeWatcher((contents) => waitingHosts.delete(contents));
/** 入れ子の文書の中で押した修飾キーを数える（画面の文書で押したキーは画面が数える。ピントは 1 つなので全体で 1 つ） */
const countTap = createDoubleTap(process.platform === "darwin");

/** ピントのあるウィンドウで fn を呼ぶ（メニューを選んだ・キーが届いたウィンドウ。なければ何もしない） */
function withFocused(fn: (win: BrowserWindow) => void) {
  const win = BrowserWindow.getFocusedWindow();
  if (win) fn(win);
}

function build() {
  if (!base) return;
  const { helpItems, appItems, reload } = base;
  const template = appMenuTemplate({
    appName: app.name,
    appItems,
    helpItems,
    items,
    passKeys,
    run: (id) => withFocused((win) => runItem(win, id)),
    pass: (combo) => withFocused((win) => sendEvent(win.webContents, "appMenu", "onPassedKey", combo)),
    reload: () => withFocused(reload),
  });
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

/** 入れ子の文書（Kickoff のブラウザのページ・ウィンドウの中の iframe）にピントがあるか */
function nestedFocus(contents: WebContents): boolean {
  if (contents.getType() === "webview") return true;
  return contents.getType() === "window" && (contents.focusedFrame?.parent ?? null) !== null;
}

/** 先に受けたキーを走らせる（メニューの項目と同じ動き） */
function runFirst(win: BrowserWindow, first: FirstKey) {
  if (first === "closeWindow") win.close();
  else if (first === "quit") app.quit();
  else runItem(win, first.item);
}

/** 入れ子の文書のあるウィンドウの画面（webview は埋め込んだ画面） */
const hostOf = (contents: WebContents): WebContents | null => (contents.getType() === "webview" ? contents.hostWebContents : contents);

/**
 * 修飾キー 2 回を数え、画面に修飾キー 2 回のキーがある修飾キーなら、その画面に知らせる（入れ子の文書の中で押したキーだけ。
 * 文書に渡すキーは止めない: 修飾キーだけでは文書の動きを変えないため）
 */
function countNestedTap(contents: WebContents, input: Input) {
  if (taps.length === 0) return;
  const key = tapKeyOfInput(input, Date.now());
  const mod = key ? countTap(key) : null;
  const host = hostOf(contents);
  if (mod !== null && host && taps.includes(mod)) sendEvent(host, "appMenu", "onDoubleTap", mod);
}

/**
 * 入れ子の文書にピントがあるときに、文書より先に受けるキー: タブ・ウィンドウを閉じる・終了のキー（ページに取られると閉じられなくなるため。
 * ページが使わなかったキーは、ふだんどおりメニューに届く）と、2 つ続けるキーの 2 つ目を待っている間のキー（そのウィンドウの画面に渡す。ページの入力欄に文字を入れない）。
 * 押し続けの繰り返しは止めるだけ（終了を呼び直さない・タブを続けて閉じない）
 */
function watchFirstKeys() {
  app.on("web-contents-created", (_e, contents) => {
    // 入れ子の文書の中のクリックでも数え直す（ページの ⇧クリックを続けても ⇧⇧ にしない）
    contents.on("input-event", (_event, input) => {
      if (input.type === "mouseDown") countTap(pointerTapKey(Date.now()));
    });
    contents.on("before-input-event", (event, input) => {
      if (input.type !== "keyDown" && input.type !== "keyUp") return;
      if (!nestedFocus(contents)) return;
      countNestedTap(contents, input);
      if (input.type !== "keyDown" || input.isComposing) return;
      const host = hostOf(contents);
      const waited = host && waitingHosts.has(host) ? waitedKeyOf(input) : null;
      if (host && waited) {
        event.preventDefault();
        // 1 つ目を押し続けた繰り返しは止めるだけ（2 つ目にしない。待ち続ける）
        if (!input.isAutoRepeat) sendEvent(host, "appMenu", "onSequenceKey", waited);
        return;
      }
      const first = firstKeyOf(input, items);
      if (!first) return;
      event.preventDefault();
      const win = host ? BrowserWindow.fromWebContents(host) : null;
      if (win && !input.isAutoRepeat) runFirst(win, first);
    });
  });
}

/** アプリのメニューを置く（起動のとき、ウィンドウを作る前に 1 回。画面の操作の項目は、画面から届くたびに置き直す） */
export function setAppMenu(menu: MenuBase) {
  if (!base) watchFirstKeys();
  base = menu;
  build();
}

/** IPC の appMenu（画面の操作の項目と戻すキーを受ける） */
export const appMenuHandlers: IpcHandlers["appMenu"] = {
  setItems: (_e, nextItems, nextPassKeys, nextTaps) => {
    // 修飾キー 2 回はメニューを作り直さずに受ける（before-input-event が毎回読む）
    taps = nextTaps;
    if (sameMenuItems(items, nextItems) && sameMenuItems(passKeys, nextPassKeys)) return;
    items = nextItems;
    passKeys = nextPassKeys;
    build();
  },
  setKeyWait: (e, waiting) => {
    if (!waiting) {
      waitingHosts.delete(e.sender);
      return;
    }
    waitingHosts.add(e.sender);
    watchWaitingHost(e.sender);
  },
};
