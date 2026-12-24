import { BrowserWindow, screen, type Rectangle } from "electron";
import type { IpcArgs, IpcGroup, IpcMethodOf, IpcSpec } from "@shared/foundation/ipc";
import { sendEvent, type IpcHandlers } from "@/foundation/desktop/ipc/register";
import { createAppWindow, mainWindow, showMainWindow } from "./window";
import { screenAreaFor, snapshotOf, trackWindowBounds, windowBounds } from "./windowBounds";
import { rememberBounds } from "./windowBoundsStore";
import { cascadeFrom, fitRect, fitSize, placeIn, type Placement } from "./windowPlacement";
import { isRouteUnder } from "./popoutRoutes";

// 別ウィンドウ（ファイル・変更・サブエージェント・子チャット・ノート・左のサイドバー・ツールパネル・タスクの資料などを、メインのウィンドウの外に出して見る。2 枚目の画面に置くなど）

/** 開いている別ウィンドウ（キーは開いたときの画面の route = 画面から見たウィンドウの ID） */
const popouts = new Map<string, BrowserWindow>();
/** 同じ別ウィンドウかの見分け（画面の popoutKey。route から、変更の移るファイルなどを除いたもの。同じものを開こうとしたら前に出す） */
const keys = new WeakMap<BrowserWindow, string>();
/** 別ウィンドウの種類ごとの違い（書いていない種類は、いつもの大きさ・webview なし・閉じ方を聞かない） */
interface PopoutLook {
  /**
   * 行き先ごとに 1 つの別ウィンドウ（欄・画面・プロジェクトごとの資料）の初めの大きさと最小の幅。最後の位置と大きさは行き先ごとに別に覚える（ほかの別ウィンドウと大きさが違うので、ほかに写さない）。
   * 開くときは画面の作業領域に収める（初めの大きさが画面より大きくても縮めて開く）。
   * shared は位置と大きさを種類で 1 つだけ覚える（行き先が増え続ける種類。同時に開いた 2 つ目からは、いちばん新しいものからずらして重ねる）
   */
  pane?: { width: number; height: number; minWidth: number; shared?: true };
  /** 埋め込みブラウザ（webview）を置く */
  webview?: true;
  /** ✕・⌘W で閉じるのを止めて画面に知らせる（子チャット = 閉じ方を聞く・ツールパネル = 状態をメインのウィンドウに戻してから閉じる・ターミナル = 動いているコマンドがあれば聞く） */
  asksBeforeClose?: true;
  /** 最小化（黄色）で Dock に入れず閉じる（子チャット = メインの会話のチップに戻す。✕ と違い、閉じ方を聞かない） */
  closeOnMinimize?: true;
  /**
   * いつも Kickoff の本体（メインのウィンドウ）より前に置く（本体を親ウィンドウにする。本体を押しても後ろに隠れない。
   * macOS では本体を動かすと一緒に動き、本体を閉じると一緒に閉じる。本体がないときに開いたものは親を持たない）
   */
  aboveMain?: true;
  /** 中身の左から最初のタブまで（px。いつもはタブの列の余白 8px。チャット欄は「表示」のボタンと「チャット」のチップの後ろ） */
  firstTabX?: number;
}
/** 種類（route の /popout/<種類>）ごとの違い。種類の名前は画面の popoutKinds と同じ */
const POPOUT_KINDS: Readonly<Record<string, PopoutLook>> = {
  sidebar: { pane: { width: 300, height: 820, minWidth: 220 } },
  // ツールパネル（種類の名前は side のまま。画面の popoutKinds・URL の /popout/side と同じ名前で受ける）
  side: { pane: { width: 1200, height: 820, minWidth: 320 }, webview: true, asksBeforeClose: true },
  // ツールパネルの画面だけ（行き先がプロジェクトと画面ごとなので、位置と大きさも画面ごとに覚える。初めの大きさはツールパネルと同じにそろえる）
  view: { pane: { width: 1200, height: 820, minWidth: 360 } },
  chat: { asksBeforeClose: true, closeOnMinimize: true },
  chats: { firstTabX: 106 },
  // 資料のウィンドウ（タスクの資料のノートをタブで並べる。プロジェクトごとに 1 つ。位置と大きさもプロジェクトごとに覚える。大きさはノートの別ウィンドウと同じ）
  docs: { pane: { width: 920, height: 820, minWidth: 420 }, aboveMain: true },
  // タスク関連ウィンドウ（タスクごとに 1 つ。左にサイドバー、右にノート・コード・PR・ブラウザなどのタブ）。最小の幅は、サイドバーの横に GitHub の中身が入る幅
  taskRelated: { pane: { width: 1160, height: 820, minWidth: 680, shared: true }, webview: true, asksBeforeClose: true, aboveMain: true },
  // タスク関連ウィンドウから外に出したタブ 1 つ
  taskRelatedTab: { pane: { width: 920, height: 820, minWidth: 420, shared: true }, webview: true, asksBeforeClose: true, aboveMain: true },
  // ファイル 1 つ（控えに残らない書きかけがあるときだけ、閉じる前に聞く）
  file: { asksBeforeClose: true },
  browser: { webview: true },
  terminal: { asksBeforeClose: true },
};
// 別ウィンドウが見せているものの見分け（画面が届ける。行き先からは分からない種類 = タブを外に出したウィンドウ）
const showing = new WeakMap<BrowserWindow, string>();
const kindOf = (route: string): string => route.slice("/popout/".length).split("?")[0];
const lookOf = (route: string): PopoutLook => POPOUT_KINDS[kindOf(route)] ?? {};
/** 閉じ方を聞かずに閉じてよい別ウィンドウ（closeSelf で閉じるもの） */
const closingQuietly = new WeakSet<BrowserWindow>();

/** IPC の windows（画面から頼まれて開く）。appUrl は Kickoff の画面の URL（同じ画面を、route のハッシュで開く） */
export function popoutHandlers(appUrl: string): IpcHandlers["windows"] {
  return {
    openPopout: (e, route, key, title, at) => openPopout(appUrl, route, key, title, at, BrowserWindow.fromWebContents(e.sender)),
    focusMain: () => void showMainWindow(),
    openMain: () => void (mainWindow() ?? showMainWindow()),
    listPopouts: () => openRoutes(),
    captureRegion: (e, rect) => captureThumbnail(e.sender, rect),
    setAlwaysOnTop: (e, on) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      // 固定はほかのアプリの上に置く別ウィンドウだけ（メインのウィンドウは固定しない）。floating はメニューや Dock より下で、ふつうのウィンドウより上
      if (win && isPopout(win)) win.setAlwaysOnTop(on, "floating");
    },
    setTitle: (e, title) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      if (win && isPopout(win)) win.setTitle(title);
    },
    setShowing: (e, key) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      if (!win || !isPopout(win)) return;
      if (key === null) showing.delete(win);
      else showing.set(win, key);
    },
    focusShowing: (_e, key) => {
      const found = [...popouts].find(([, w]) => !w.isDestroyed() && showing.get(w) === key);
      if (!found) return null;
      bringToFront(found[1]);
      return found[0];
    },
    closeSelf: (e) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      if (win && isPopout(win)) closeQuietly(win);
    },
    // ✕ と同じ（閉じ方を聞く種類は close で止めて聞く）。メインのウィンドウは閉じない（⌘W で本体が閉じて Dock から消えないように。閉じるのは ⇧⌘W）
    requestClose: (e) => {
      const win = BrowserWindow.fromWebContents(e.sender);
      if (win && isPopout(win)) win.close();
    },
  };
}

/** 開いている別ウィンドウの route（閉じかけのものは入れない） */
const openRoutes = (): string[] => [...popouts].flatMap(([route, win]) => (win.isDestroyed() ? [] : [route]));

/** 開いている別ウィンドウが変わったことを、全部のウィンドウに知らせる（どのウィンドウの流れのカードも「別ウィンドウで表示中」を出せるように） */
const announcePopouts = () => broadcast("windows", "onPopoutsChanged", openRoutes());

/** 画面のウィンドウ（メインのウィンドウと開いている別ウィンドウ。AI の埋め込みブラウザの頼みを送る先。ツールパネル・ブラウザのタブは別ウィンドウにもある） */
export function appWindows(): BrowserWindow[] {
  const main = mainWindow();
  return [...(main ? [main] : []), ...popouts.values()].filter((w) => !w.isDestroyed());
}

/** 本体を閉じると一緒に閉じる別ウィンドウ（aboveMain で本体を親に持つもの） */
export const windowsClosingWith = (main: BrowserWindow): BrowserWindow[] => [...popouts.values()].filter((w) => !w.isDestroyed() && w.getParentWindow() === main);

/** 行き先がその頭のどれかに当てはまる、開いている別ウィンドウ */
export const windowsUnder = (heads: readonly string[]): BrowserWindow[] =>
  [...popouts].flatMap(([route, w]) => (!w.isDestroyed() && isRouteUnder(route, heads) ? [w] : []));

/** 別ウィンドウを、閉じ方を聞かずに閉じる（確かめが済んだもの） */
export function closeQuietly(win: BrowserWindow): void {
  closingQuietly.add(win);
  win.close();
}

/** 画面のウィンドウすべて（preload のあるウィンドウだけ。開発者ツールのウィンドウには送らない）に知らせる */
export function broadcast<G extends IpcGroup, M extends IpcMethodOf<G, "event">>(group: G, method: M, ...args: IpcArgs<IpcSpec<G, M>>) {
  for (const win of appWindows()) sendEvent(win.webContents, group, method, ...args);
}

/**
 * 別ウィンドウの中身の左上から見た、最初のタブの左上の位置（別ウィンドウの見出し .popout-bar の 36px ＋ タブの列の上の余白 6px。左はタブの列の余白 8px、
 * チャットはその後ろに「表示」のボタンと「チャット」のチップがある）。開発版で測った値で、画面（styles の .popout-bar・.panel-tabs）を変えたら直す
 */
const firstTabInContent = (route: string) => ({ x: lookOf(route).firstTabX ?? 8, y: 42 });

/**
 * 離した所にウィンドウを置く位置（tab = 最初のタブの左上を置く画面の位置。新しいウィンドウのタブが、離したときのタブとぴったり重なるように。
 * titleBar = タイトルバーの高さ）。作業領域に収めるのは呼ぶ側（fitRect）
 */
function dropOrigin(route: string, tab: { x: number; y: number }, titleBar: number): { x: number; y: number } {
  const first = firstTabInContent(route);
  return { x: tab.x - first.x, y: tab.y - first.y - titleBar };
}

/**
 * 別ウィンドウを開く画面の作業領域。離した所があればその画面、位置があればいちばん重なる画面（どこにも重ならなければいちばん近い画面）、
 * どちらもなければ開いたウィンドウのある画面（Electron が位置なしで開くときに選ぶ、前にあるウィンドウの画面と同じ。開いたウィンドウがなければポインタのある画面）
 */
function openingArea(placement: Placement, dropAt: { x: number; y: number } | null, opener: BrowserWindow | null): Rectangle {
  if (dropAt) return screen.getDisplayNearestPoint({ x: Math.round(dropAt.x), y: Math.round(dropAt.y) }).workArea;
  const { x, y, width, height } = placement;
  if (x !== undefined && y !== undefined) return screenAreaFor({ x, y, width, height });
  if (opener && !opener.isDestroyed()) return screen.getDisplayMatching(opener.getBounds()).workArea;
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
}

/** タブのドラッグのサムネイルの幅（px。Retina で 220pt に見せるため 2 倍） */
const THUMBNAIL_WIDTH = 440;

/** 画面のその範囲を撮って、サムネイルの幅に縮めた JPEG の data URL にする（撮れなければ null） */
async function captureThumbnail(wc: Electron.WebContents, rect: Rectangle): Promise<string | null> {
  const area = { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.max(1, Math.round(rect.width)), height: Math.max(1, Math.round(rect.height)) };
  const image = await wc.capturePage(area).catch(() => null);
  if (!image || image.isEmpty()) return null;
  const small = image.getSize().width > THUMBNAIL_WIDTH ? image.resize({ width: THUMBNAIL_WIDTH, quality: "good" }) : image;
  return `data:image/jpeg;base64,${small.toJPEG(80).toString("base64")}`;
}

/** 開いている別ウィンドウか（メインのウィンドウから closeSelf を呼ばれても閉じない） */
function isPopout(win: BrowserWindow): boolean {
  for (const w of popouts.values()) if (w === win) return true;
  return false;
}

/** 開いている、同じ種類のいちばん新しい別ウィンドウの位置と大きさ（なければ null。最大化などの間は、戻したときの大きさ） */
function newestOf(kind: string): Rectangle | null {
  const win = [...popouts].findLast(([route, w]) => kindOf(route) === kind && !w.isDestroyed())?.[1];
  return win?.getNormalBounds() ?? null;
}

function bringToFront(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** 別ウィンドウを開く（同じ見分けのものがもう開いていれば前に出す）。返り値は、もう開いていたか */
function openPopout(appUrl: string, route: string, key: string, title: string, dropAt: { x: number; y: number } | null, opener: BrowserWindow | null): boolean {
  const existing = [...popouts.values()].find((w) => !w.isDestroyed() && keys.get(w) === key);
  if (existing) {
    bringToFront(existing);
    return true;
  }
  const look = lookOf(route);
  const pane = look.pane;
  // 覚えた位置と大きさ（再起動しても残る。windowBounds.ts）。欄などは行き先ごと（shared は種類ごと）に同じ所へ、ほかは最後に閉じた（動かした）ものから少しずらして同じ大きさで開く
  const paneKey = pane?.shared ? kindOf(route) : route;
  const newest = pane?.shared ? newestOf(paneKey) : null;
  const remembered = pane ? windowBounds().pane(paneKey) : windowBounds().popout();
  const usual: Placement = pane
    ? newest ? cascadeFrom(newest) : (remembered ?? { width: pane.width, height: pane.height })
    : remembered ? cascadeFrom(remembered) : { width: 920, height: 820 };
  const min = { width: pane?.minWidth ?? 420, height: 320 };
  // 開く画面の作業領域に収める（大きさが入らなければ縮め、はみ出す分はずらす。覚えた位置から 24px ずらして画面の外へ出たときも）
  const area = openingArea(usual, dropAt, opener);
  const size = fitSize(usual, area, min);
  // タブをウィンドウの外へドラッグして離したときは、離した所にウィンドウの上の端が来るように置く（Chrome のタブと同じ。大きさはいつもの大きさ）
  // タイトルバーの高さは、作ってから中身の位置と比べて決める（作るときはタイトルバーの分をずらさずに置き、作ってから置き直す）
  const at = dropAt ? fitRect({ ...size, ...dropOrigin(route, dropAt, 0) }, area, min) : placeIn({ ...usual, ...size }, area, min);
  const main = look.aboveMain ? mainWindow() : undefined;
  const parent = main && !main.isDestroyed() ? { parent: main } : {};
  const win = createAppWindow({ ...at, ...parent, minWidth: min.width, minHeight: min.height, title, webview: look.webview ?? false }, `別ウィンドウ（${title}）`);
  if (dropAt) {
    const titleBar = win.getContentBounds().y - win.getBounds().y;
    const placed = fitRect({ ...size, ...dropOrigin(route, dropAt, titleBar) }, area, min);
    win.setPosition(placed.x, placed.y);
  }
  // ウィンドウの名前は開いたときのもの（画面の <title> で書き換えない）
  win.on("page-title-updated", (e) => e.preventDefault());
  const url = new URL(appUrl);
  url.hash = route;
  void win.loadURL(url.toString());
  // 動かした・大きさを変えたら覚え（書くのは止まってからまとめて）、閉じるときは書き切る（最小化で閉じる子チャットは close が来ないので、動かしたときの分が残る）
  const remember = () => {
    if (win.isDestroyed()) return;
    const store = windowBounds();
    if (pane) store.setPane(paneKey, rememberBounds(store.pane(paneKey), snapshotOf(win)));
    else store.setPopout(rememberBounds(store.popout(), snapshotOf(win)));
  };
  trackWindowBounds(win, remember);
  win.on("closed", () => {
    if (popouts.get(route) === win) popouts.delete(route);
    announcePopouts();
    // メインのウィンドウに知らせる（サイドバー・ツールパネルを移したままにしない。画面が知らせられずに閉じたときも）
    sendEvent(mainWindow()?.webContents, "windows", "onPopoutClosed", route);
  });
  if (look.closeOnMinimize) win.on("minimize", () => win.destroy());
  if (look.asksBeforeClose) {
    // ✕・⌘W は閉じるのを止めて画面に知らせ、子チャットは閉じ方（表示だけ消す / アーカイブ / 削除）を聞き、ツールパネルは状態をメインのウィンドウに戻し、
    // ターミナルは動いているコマンドがあれば聞く。
    // 済んだら画面が closeSelf で閉じる。
    // 画面の beforeunload では止められない（利用者の操作がないページの beforeunload は Chromium が無視する）。
    // アプリの終了は app.exit で閉じる（close が来ない）ので、ここで止めても終われる
    win.on("close", (e) => {
      // 中の枠（埋め込みのページ・図）の読み込みは数えない（読み込みが続くページを開いていると、聞かずに閉じてしまう）
      if (closingQuietly.has(win) || win.webContents.isLoadingMainFrame()) return;
      e.preventDefault();
      win.focus();
      sendEvent(win.webContents, "windows", "onCloseRequested");
    });
  }
  popouts.set(route, win);
  keys.set(win, key);
  announcePopouts();
  return false;
}
