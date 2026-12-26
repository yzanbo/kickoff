// Electron のメインプロセスの入口。起動の順番だけを書く（中身は app/ ipc/ browser/ terminal/ notifications/ diagnostics/）
import { app, BrowserWindow, dialog } from "electron";
import { errorMessage } from "@shared/foundation/errors";
import { setAppMenu } from "@/foundation/desktop/app/appMenu";
import { dropCompileCacheEnv } from "@/foundation/desktop/app/compileCache";
import { prepareAppSession } from "@/foundation/desktop/app/appSession";
import { createCoreProcess } from "@/foundation/desktop/app/coreHost";
import { CoreStartError } from "@/foundation/desktop/app/coreChild";
import type { CoreProcess } from "@/foundation/desktop/app/coreProcess";
import { seedDevDataOnce, setupEnvironment } from "@/foundation/desktop/app/environment";
import { registerShutdown } from "@/foundation/desktop/app/shutdown";
import { watchDockPresence } from "@/foundation/desktop/app/dockPresence";
import { startKeepAwake } from "@/foundation/desktop/app/keepAwake";
import { logLaunch, startupLog, watchChildProcesses } from "@/foundation/desktop/app/startupLog";
import { allowHangStacks, enableHangStacks, logDisplayEvents } from "@/foundation/desktop/app/hangWatch";
import { isQuitting, mainWindow, openMainWindow, reopenHeldWindows, setMainCloseGuard, setMainWindowUrl, showMainWindow } from "@/foundation/desktop/app/window";
import { browserDesktop } from "@/features/browser/desktop";
import { diagnosticsDesktop } from "@/features/diagnostics/desktop";
import { checkUpdatesFromMenu, setRecordingGate, updatesDesktop, watchUpdateNotice } from "@/features/updates/desktop";
import { createMeetingRecordingDesktop } from "@/features/meetingRecording/desktop";
import { createMenubarDesktop, createPinstageBadges } from "@/features/notifications/desktop";
import { watchMainStalls } from "@/foundation/desktop/app/stalls";
import { markMain, startMetricsLog } from "@/foundation/desktop/app/bootRecorder";
import { coreDesktop, foundationDesktop, registerIpc } from "@/foundation/desktop/foundationPart";
import { confirmForRestart, confirmMainClose, quitDrafts } from "@/foundation/desktop/leave/leaveWindows";
import { mergeParts, type DesktopPart } from "@/foundation/desktop/parts";
import { NATIVE_API } from "@/app/shared/ipc";
import { DEV_DATA_SEED_RULES } from "@/app/shared/devData";
import { confirmReload, setTerminalCore } from "@/foundation/desktop/terminal/terminals";
import { timed } from "@/foundation/core/system/stallWatch";

// メインのコードを読み終えた時刻（起動の時刻の記録。diagnostics/bootRecorder.ts）
markMain("mainLoaded");
// 1. 名前・保存先を決め、起動の記録を始める（~/Library/Logs/<アプリ名>/startup.log。入れ替えた直後だけ画面が出ないことの原因を追うため）
const { port, devUrl } = setupEnvironment();
logLaunch();
// 環境変数 NODE_COMPILE_CACHE で起動されたら記録に残し、子のプロセスには受け継がせない（メインでは Node が起動の初めに読むので止められない。app/compileCache.ts）
const envCompileCache = dropCompileCacheEnv();
if (envCompileCache) startupLog(`環境変数 NODE_COMPILE_CACHE を付けて起動されました（${envCompileCache}）。コアのプロセスには渡しません`);
// イベントループの詰まりをいつも見張る（~/Library/Logs/<アプリ名>/stalls.jsonl。diagnostics/stalls.ts）
watchMainStalls();
watchChildProcesses();
// 画面が応答しなくなったとき、止まっている JavaScript の場所を取れるようにする（app/hangWatch.ts）
enableHangStacks();
// 2. 開発のデータがまだなければ、本番のデータから一度だけ写す（起動中の印を作る前に）
timed("boot:seedDevData", () => seedDevDataOnce(DEV_DATA_SEED_RULES))();
// 3. 機能の部品の起動の初めの分（埋め込みブラウザの安全設定・コンソールの見張りは、ウィンドウを作る前に登録しておく）
// メニューバーの「アップデートを確認…」は updates（上の機能）の動きなので、ここで渡す。ほかの機能が足す行（contributions）も上の機能が作ってここで渡す
// 会議の録音はメインが録音のコマンドから直に受けて、メニューバーの行（経過・止める）を出す（コアが止まっていても出すため）
const meetingRecording = createMeetingRecordingDesktop();
// アプリの中の更新は会議の録音のあとに回し、入れ始めたら録り始めさせない（updates は上の機能なので、ここでつなぐ）
setRecordingGate(meetingRecording);
const menubar = createMenubarDesktop({ checkForUpdates: checkUpdatesFromMenu, contributions: [meetingRecording.menubar] });
// 新しい版の知らせ（設定の ⚙ の印と同じ決まり）を、メニューバーの印・ツールチップ・メニューの先頭の行にも出す
watchUpdateNotice((version) => menubar.setUpdate(version));
const featureParts: DesktopPart[] = [browserDesktop, diagnosticsDesktop, meetingRecording.part, updatesDesktop, menubar.part];
for (const part of featureParts) part.start?.();

let core: CoreProcess | undefined;
const pinstageBadges = createPinstageBadges({
  platform: process.platform,
  packaged: app.isPackaged,
  appData: () => app.getPath("appData"),
  mainContents: () => mainWindow()?.webContents,
  log: (operation, error) => startupLog(`Pinstage のバッジの${operation === "write" ? "書き出し" : "削除"}に失敗しました: ${errorMessage(error)}`),
});

// 4. 1 つだけ起動する（2 つ目は、いまのウィンドウを前に出して終わる）
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // 2 つ目は、いまのウィンドウを前に出して終わる（ウィンドウがなければ作る）
  app.on("second-instance", () => showMainWindow());
  app.whenReady().then(start);
}

/**
 * 準備ができたら: コアのプロセスを fork（ログインシェルの PATH・DB・HTTP はコアの中で進む）→ IPC・メニュー → ウィンドウを先に作る
 * → コアの ready を待って画面のセッション → 画面を読み込む
 */
async function start() {
  markMain("whenReady");
  startupLog("whenReady");
  // 開発時は electron-vite の dev サーバーが画面を配り、製品版はコアが配る（URL はポートから先に分かる）
  const url = devUrl ?? `http://127.0.0.1:${port}`;
  const parts: DesktopPart[] = [foundationDesktop(url, pinstageBadges.setStateBadges), ...featureParts];
  const coreProcess = createCoreProcess({ port, devUrl, hostMethods: mergeParts(parts).hostMethods, holdAsking: meetingRecording.holdAsking });
  for (const part of parts) part.connectCore?.(coreProcess);
  core = coreProcess;
  markMain("coreForked");
  const ready = coreProcess.start();
  // ディスプレイの抜き差し・スリープを起動の記録に書く（画面が応答しなくなったきっかけを照らし合わせるため）
  logDisplayEvents();
  // 本体を閉じる前に、保存していない書きかけを確かめる
  setMainCloseGuard(confirmMainClose);
  const restoreGate = {
    blockedBy: () => (meetingRecording.busy() ? "会議の録音とまとめが終わってから、もう一度行ってください" : null),
    hold: (held: boolean) => meetingRecording.setStartBlock("restore", held ? "Kickoff を起動し直しています" : null),
    confirmLeave: confirmForRestart,
  };
  const merged = mergeParts([...parts, coreDesktop(coreProcess, restoreGate)]);
  registerIpc(url, NATIVE_API, merged);
  setAppMenu({ helpItems: merged.menu, appItems: merged.appMenu, reload: (win) => void confirmReload(win).then((ok) => ok && win.webContents.reload()) });
  // 画面のセッション（認証の Cookie）はコアの ready のあと。ウィンドウはその前に作り、読み込みだけ待たせる（部品の読み込み前の用意も待つ）
  const session = Promise.all([
    ready.then(async (r) => {
      await prepareAppSession(url, r.token);
      allowHangStacks(url);
      startupLog("認証の Cookie を設定しました");
    }),
    ...parts.map((part) => part.beforeLoad?.()),
  ]).then(() => {});
  setMainWindowUrl(url, session);
  // ログイン時に起動したときも、自分で起動したときと同じくウィンドウを出す
  openMainWindow(url, session);
  // ウィンドウを閉じきったら Dock から消し、開いたら戻す
  watchDockPresence();
  try {
    const r = await ready;
    // コアのプロセスの段階（epoch ms。起動の時刻の 1 行に出す）
    markMain("core.processStart", r.timings.processStart);
    markMain("core.modulesLoaded", r.timings.modulesLoaded);
    markMain("core.dbOpened", r.timings.dbOpened);
    markMain("core.listening", r.timings.listening);
    markMain("coreReady");
    startupLog(`コアを起動しました ${r.localUrl} pid=${r.pid}`);
  } catch (e) {
    startupLog(`コアを起動できません: ${errorMessage(e)}`);
    // 終了の片付け中なら、任せて何も出さない（ダイアログを出すと、閉じるまで片付けも止まる）
    if (isQuitting()) return;
    // 会議の録音中なら終えずに、待たない出し方で知らせ、メニューバーの経過と「止める」を残す（読み込めない画面のウィンドウは閉じる）
    if (await meetingRecording.holdWithoutCore(errorMessage(e))) {
      for (const win of BrowserWindow.getAllWindows()) win.destroy();
      return;
    }
    // どうするかを聞いて［終了］を選んだ・聞いている間に終了したときは、重ねて出さない
    if (!(e instanceof CoreStartError && e.answered)) dialog.showErrorBox("Kickoff を起動できません", `コアの起動に失敗しました（ポート ${port}）。\n${errorMessage(e)}`);
    app.quit();
    return;
  }
  await session;
  // 機能の部品の準備ができたあとの分（記録にコアを入れる・埋め込みブラウザの拡張機能を読み込む）
  for (const part of parts) part.ready?.();
  // 60 秒ごとにプロセスと画面とコアのメモリを metrics.jsonl に書く
  startMetricsLog(() => coreProcess.call("metrics"));
  // 作業中と、スマホ連携がオンで電源につないでいる間は、本体を眠らせない（app/keepAwake.ts）
  startKeepAwake(coreProcess);
  // 内蔵ターミナルのシェルはコアで動き、画面はコアの WebSocket でつなぐ。画面が消えたら、その画面のシェルを止める（terminal/terminals.ts）
  setTerminalCore({
    closeOwnedBy: (owner) => void coreProcess.call("terminal.closeOwnedBy", owner).catch(() => {}),
    countOwnedBy: (owner) => coreProcess.call("terminal.countOwnedBy", owner),
  });
  // Mac では、ウィンドウを閉じたあとにもう一度起動された（Finder・Spotlight）ら作り直す（Dock はウィンドウを開くと戻る。終了の片付け中は作らない）。
  // 終える前に待っている間なら、隠したウィンドウを戻して終えるのをやめる
  app.on("activate", () => {
    if (isQuitting()) return;
    reopenHeldWindows();
    if (BrowserWindow.getAllWindows().length === 0) openMainWindow(url);
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// 5. 終了時の片付け（shutdown.ts。before-quit の流れは変えない）。終了が決まったら、Pinstage のバッジを消し、メニューバーの補助コマンドを止める。
// 終える前に聞くもの（作業中のチャットのあと）は機能の部品が quitChecks で出し、そのあとに保存していない書きかけを確かめる（quitDrafts）
registerShutdown(
  () => core,
  async () => {
    await Promise.all([pinstageBadges.close(), menubar.close()]);
  },
  mergeParts(featureParts).quitChecks,
  quitDrafts,
);
