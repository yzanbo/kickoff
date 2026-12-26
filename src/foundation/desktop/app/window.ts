import { app, BrowserWindow, screen, type BrowserWindowConstructorOptions } from "electron";
import { followAppearance, windowBackground } from "./appearance";
import { guardClose } from "./closeGuard";
import { PRELOAD_FILE } from "./environment";
import { denyNewWindows, guardAppNavigation } from "./windowGuard";
import { watchWindowLoad } from "./startupLog";
import { watchRendererHang } from "./hangWatch";
import { markMain } from "@/foundation/desktop/app/bootRecorder";
import { finishWindowBounds, pauseWindowBounds, screenAreaFor, snapshotOf, trackWindowBounds, windowBounds } from "./windowBounds";
import { rememberMain } from "./windowBoundsStore";
import { centerIn, placeIn } from "./windowPlacement";

// メインのウィンドウ（Kickoff の画面）。Mac ではウィンドウを閉じてもアプリは残り、Dock を押すと作り直す

let current: BrowserWindow | undefined;
/** 画面の URL（ウィンドウがないときに作り直すため。index.ts が準備のあとに渡す） */
let mainUrl: string | undefined;
/** 画面を読み込む前に待つもの（コアの準備と Cookie）。起動の途中で作り直したウィンドウも、これを待ってから読み込む */
let mainBefore: Promise<unknown> | undefined;
/** 終了の片付け中か（ウィンドウを隠したあと。片付けが終わればプロセスごと終わるので戻さない） */
let quitting = false;

/** 閉じる前に呼ぶ関数（setMainCloseGuard） */
let closeGuard: ((win: BrowserWindow) => Promise<boolean>) | undefined;

/**
 * メインのウィンドウを閉じる前に呼ぶ関数を決める（保存していない書きかけの確かめ。閉じてよければ true）。
 * 別ウィンドウの部品がこのファイルを読むので、逆は読めず、src/app/desktop がつなぐ
 */
export function setMainCloseGuard(guard: (win: BrowserWindow) => Promise<boolean>) {
  closeGuard = guard;
}

/** ✕・⇧⌘W を止めて確かめる（読み込み中・落ちた画面でも、一緒に閉じる別ウィンドウに書きかけがありうる。終了と更新は close を通らない） */
function guardMainClose(win: BrowserWindow) {
  guardClose(win, () => {
    const guard = quitting ? undefined : closeGuard;
    return guard ? () => guard(win) : null;
  });
}

/** 画面の URL を覚える（ウィンドウを出さずに起動したとき・ウィンドウを閉じたあとに、通知・2 つ目の起動からウィンドウを作るため） */
export function setMainWindowUrl(url: string, before: Promise<unknown>) {
  mainUrl = url;
  mainBefore = before;
}

/**
 * Kickoff の画面のウィンドウを作る（メインのウィンドウと別ウィンドウで同じ: preload・砂場・地の色をテーマに合わせる・新しいウィンドウの要求では何も開かず、アプリの出どころの外へは移らない・
 * 応答しなくなったら止まった場所を書き、戻らなければ読み込み直すかを聞く）。webview: 埋め込みブラウザを置くか。label: 応答しないときの文のウィンドウの名前
 */
export function createAppWindow(options: BrowserWindowConstructorOptions & { webview: boolean }, label: string): BrowserWindow {
  const { webview, ...rest } = options;
  const win = new BrowserWindow({
    ...rest,
    // 画面を読み込む前・大きさを変えている間に見える地の色。選んでいるテーマの --bg と同じにする（app/appearance.ts）
    backgroundColor: windowBackground(),
    // 埋め込みブラウザのページの安全設定は、browser の hardenWebviews がすべての webview に効かせる。
    // plugins: Chromium の組み込みの PDF ビューアー（開いたノートの PDF を iframe で出す）はプラグインとして動くので、既定（false）のままだと描かれない。
    // Electron が積むプラグインはこれだけで、ほかのプラグインは入れられない。webview には効かない（webview の plugins は別の属性）
    webPreferences: { preload: PRELOAD_FILE, contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: webview, plugins: true },
  });
  followAppearance(win);
  denyNewWindows(win.webContents);
  guardAppNavigation(win.webContents, () => mainUrl);
  watchRendererHang(win, label);
  return win;
}

/** メインのウィンドウの初めの大きさ（覚えた位置と大きさがないとき。画面の作業領域に収まらなければ縮める） */
const MAIN_SIZE = { width: 1360, height: 880 };
/**
 * メインのウィンドウの最小。ウィンドウを並べるアプリで 4 分割にしても収まる小ささ。幅 720px 以下は縦 1 列の画面（スマホ向け。styles/layout.css の @media）になるので、
 * その 1 つ上で止める。高さは、チャットの送信欄が欠けずに収まるところ
 */
const MAIN_MIN = { width: 721, height: 480 };

/** いまのメインのウィンドウ（閉じていれば undefined） */
export const mainWindow = (): BrowserWindow | undefined => current;

/**
 * メインのウィンドウを作り、画面（url）を読み込む。before を渡せば、ウィンドウだけ先に作って（画面のプロセスの準備をコアの起動と重ねる）、
 * それが済んでから読み込む（起動のとき: コアの ready と画面のセッションの Cookie。失敗したら読み込まない = アプリは終わる）
 */
export function openMainWindow(url: string, before?: Promise<unknown>) {
  // 前に覚えた位置と大きさで開く（つないでいる画面が変わっていれば、いちばん近い画面の作業領域に収める）。初めては主の画面の真ん中
  const saved = windowBounds().main();
  const at = saved ? placeIn(saved.bounds, screenAreaFor(saved.bounds), MAIN_MIN) : centerIn(MAIN_SIZE, screen.getPrimaryDisplay().workArea, MAIN_MIN);
  const win = createAppWindow(
    {
      ...at,
      minWidth: MAIN_MIN.width,
      minHeight: MAIN_MIN.height,
      // フルスクリーンで閉じた・終えたなら、フルスクリーンで開く。false を明示すると macOS ではフルスクリーンのボタンが効かなくなるので、そのときは渡さない
      ...(saved?.fullScreen ? { fullscreen: true } : {}),
      title: app.getName(),
      titleBarStyle: "hiddenInset",
      // 信号機ボタンの位置を固定し、画面側の開閉ボタンと高さをそろえる（画面の .titlebar-toggle と対応）
      trafficLightPosition: { x: 14, y: 14 },
      // 開発中のアプリのプレビュー・ドキュメント閲覧用の埋め込みブラウザ
      webview: true,
    },
    "メインのウィンドウ",
  );
  if (saved?.maximized && !saved.fullScreen) win.maximize();
  trackMainBounds(win);
  guardMainClose(win);
  // 起動の時刻（diagnostics/bootRecorder.ts。最初の 1 回だけ覚える）
  markMain("windowCreated");
  win.webContents.on("did-start-loading", () => markMain("loadStart"));
  win.webContents.on("dom-ready", () => markMain("domReady"));
  win.webContents.on("did-finish-load", () => markMain("loaded"));
  const load = () => {
    if (win.isDestroyed()) return;
    watchWindowLoad(win.webContents, url);
    void win.loadURL(url);
  };
  if (before) before.then(load, () => {});
  else load();
  win.on("closed", () => {
    if (current === win) current = undefined;
  });
  current = win;
}

/** メインのウィンドウの位置と大きさ・最大化・フルスクリーンを覚える（書くのは止まってからまとめて。閉じるときは書き切る） */
function trackMainBounds(win: BrowserWindow) {
  const remember = () => {
    if (!win.isDestroyed()) windowBounds().setMain(rememberMain(windowBounds().main(), snapshotOf(win)));
  };
  trackWindowBounds(win, remember);
  win.on("maximize", remember);
  win.on("unmaximize", remember);
  win.on("enter-full-screen", remember);
  win.on("leave-full-screen", remember);
}

/**
 * 終了が決まったら、すべてのウィンドウ（メイン・別ウィンドウ・埋め込みブラウザ）を隠す。片付けはほかのプロセスを待つだけなので、ウィンドウを出しておく要はない。
 * 閉じずに隠すのは、画面のプロセスが最後の保存の書き出し（localStorage）まで要り、閉じると画面の後片付け（ターミナルのシェルを止めるなど）が片付けと別の順で動くため。
 * 以後はウィンドウを出さない（Dock・通知・2 つ目の起動で開き直すと、片付けの途中の画面を触れてしまう）
 */
export function hideWindowsForQuit() {
  quitting = true;
  // 隠す前にウィンドウのいまの位置と大きさを読み直して書き切る（隠す・終わるで変わる様子は覚えず、終える前の様子で次に開く）
  finishWindowBounds();
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.hide();
}

/** 終える前に待つ間に、隠したウィンドウを戻して、終えるのをやめる手（null = 待っていない） */
let reopen: (() => void) | null = null;

/**
 * 終える前に待つ間（quitHold.ts）、見えているウィンドウを隠す（最小化したものは Dock に残す）。まだ終わらないので、Dock・⌘Tab・通知・2 つ目の起動などで
 * 開き直したら、隠したものを戻して onReopen を呼ぶ。返した関数は、待ち終えたら呼ぶ（以後は開き直しを受けない）
 */
export function hideWindowsForHold(onReopen: () => void): () => void {
  const resumeBounds = pauseWindowBounds();
  const focused = BrowserWindow.getFocusedWindow();
  const hidden = BrowserWindow.getAllWindows()
    .filter((win) => !win.isDestroyed() && win.isVisible() && !win.isMinimized())
    .map((win) => ({ win, fullScreen: win.isFullScreen() }));
  for (const { win } of hidden) win.hide();
  const stop = () => {
    reopen = null;
    app.off("did-become-active", back);
  };
  const back = () => {
    // 待つ間に Mac の終了などで片付けに入ったら、もう戻さない
    if (quitting) return;
    stop();
    for (const { win, fullScreen } of hidden) {
      if (win.isDestroyed()) continue;
      win.showInactive();
      if (fullScreen && !win.isFullScreen()) win.setFullScreen(true);
    }
    // 前に出すだけでは入力を受けないので、隠す前に使っていたウィンドウに戻す
    const shown = hidden.map(({ win }) => win).filter((win) => !win.isDestroyed());
    (shown.find((win) => win === focused) ?? shown.at(-1))?.focus();
    resumeBounds();
    onReopen();
  };
  reopen = back;
  app.on("did-become-active", back);
  return stop;
}

/** 終える前に待っているところを開き直した（待っていなければ何もせずに false） */
export function reopenHeldWindows(): boolean {
  if (!reopen) return false;
  reopen();
  return true;
}

/** 終了の片付け中か（Dock を押したときにウィンドウを作り直さないため） */
export const isQuitting = (): boolean => quitting;

/** メインのウィンドウを前に出す（2 つ目を起動しようとしたとき・通知を押したとき。終了の片付け中は出さない）。before = なければ作るウィンドウの、画面を読み込む前に待つもの */
export function showMainWindow(hash = "", before = mainBefore): boolean {
  if (quitting) return false;
  reopenHeldWindows();
  const existed = current !== undefined;
  if (current) {
    if (current.isMinimized()) current.restore();
    current.show();
  } else if (mainUrl) {
    // ウィンドウがなければ（閉じた）、その画面（hash）で作る。作ったときは false（中身の画面はまだ読み込んでいない）
    openMainWindow(mainUrl + hash, before);
  }
  // 選んだのはほかのアプリ（通知・メニューバーの補助コマンド）のことがあり、ウィンドウがない間は Dock からも消えているので、ウィンドウがほかのアプリの後ろに出ないよう前に出す
  app.focus({ steal: true });
  return existed;
}
