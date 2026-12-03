import { app, BrowserWindow, type BrowserWindowConstructorOptions } from "electron";
import { followAppearance, windowBackground } from "./appearance";
import { PRELOAD_FILE } from "./environment";
import { denyNewWindows, guardAppNavigation } from "./windowGuard";
import { watchWindowLoad } from "./startupLog";
import { watchRendererHang } from "./hangWatch";
import { markMain } from "@/foundation/desktop/app/bootRecorder";

// メインのウィンドウ（Kickoff の画面）。Mac ではウィンドウを閉じてもアプリは残り、Dock を押すと作り直す

let current: BrowserWindow | undefined;
/** 画面の URL（窓がないときに作り直すため。index.ts が準備のあとに渡す） */
let mainUrl: string | undefined;
/** 終了の片付け中か（窓を隠したあと。片付けが終わればプロセスごと終わるので戻さない） */
let quitting = false;

/** 画面の URL を覚える（窓を出さずに起動したとき・窓を閉じたあとに、通知・2 つ目の起動から窓を作るため） */
export function setMainWindowUrl(url: string) {
  mainUrl = url;
}

/**
 * Kickoff の画面の窓を作る（メインのウィンドウと別ウィンドウで同じ: preload・砂場・地の色をテーマに合わせる・新しいウィンドウの要求では何も開かず、アプリの出どころの外へは移らない・
 * 応答しなくなったら止まった場所を書き、戻らなければ読み込み直すかを聞く）。webview: 埋め込みブラウザを置くか。label: 応答しないときの文の窓の名前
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

/** いまのメインのウィンドウ（閉じていれば undefined） */
export const mainWindow = (): BrowserWindow | undefined => current;

/**
 * メインのウィンドウを作り、画面（url）を読み込む。before を渡せば、窓だけ先に作って（画面のプロセスの準備をコアの起動と重ねる）、
 * それが済んでから読み込む（起動のとき: コアの ready と画面のセッションの Cookie。失敗したら読み込まない = アプリは終わる）
 */
export function openMainWindow(url: string, before?: Promise<unknown>) {
  const win = createAppWindow(
    {
      width: 1360,
      height: 880,
      // 窓を並べるアプリで 4 分割にしても収まる小ささ。幅 720px 以下は縦 1 列の画面（スマホ向け。styles/layout.css の @media）になるので、
      // その 1 つ上で止める。高さは、チャットの送信欄が欠けずに収まるところ
      minWidth: 721,
      minHeight: 480,
      title: app.getName(),
      titleBarStyle: "hiddenInset",
      // 信号機ボタンの位置を固定し、画面側の開閉ボタンと高さをそろえる（画面の .titlebar-toggle と対応）
      trafficLightPosition: { x: 14, y: 14 },
      // 開発中のアプリのプレビュー・ドキュメント閲覧用の埋め込みブラウザ
      webview: true,
    },
    "メインのウィンドウ",
  );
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

/**
 * 終了が決まったら、すべての窓（メイン・別ウィンドウ・埋め込みブラウザ）を隠す。片付けはほかのプロセスを待つだけなので、窓を出しておく要はない。
 * 閉じずに隠すのは、画面のプロセスが最後の保存の書き出し（localStorage）まで要り、閉じると画面の後片付け（ターミナルのシェルを止めるなど）が片付けと別の順で動くため。
 * 以後は窓を出さない（Dock・通知・2 つ目の起動で開き直すと、片付けの途中の画面を触れてしまう）
 */
export function hideWindowsForQuit() {
  quitting = true;
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.hide();
}

/** 終了の片付け中か（Dock を押したときに窓を作り直さないため） */
export const isQuitting = (): boolean => quitting;

/** メインのウィンドウを前に出す（2 つ目を起動しようとしたとき・通知を押したとき。終了の片付け中は出さない） */
export function showMainWindow(hash = ""): boolean {
  if (quitting) return false;
  const existed = current !== undefined;
  if (current) {
    if (current.isMinimized()) current.restore();
    current.show();
  } else if (mainUrl) {
    // 窓がなければ（閉じた）、その画面（hash）で作る。作ったときは false（中身の画面はまだ読み込んでいない）
    openMainWindow(mainUrl + hash);
  }
  // 選んだのはほかのアプリ（通知・メニューバーの補助コマンド）のことがあり、窓がない間は Dock からも消えているので、窓がほかのアプリの後ろに出ないよう前に出す
  app.focus({ steal: true });
  return existed;
}
