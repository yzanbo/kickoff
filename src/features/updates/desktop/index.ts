// 更新のメインの部品（src/app/desktop/index.ts が土台へ渡す）: IPC の updates・メニューの「アップデートを確認…」・「Kickoff について」のダイアログ・
// 版が変わったときの画面の HTTP キャッシュの片付け。新しい版を確かめるのは、印鑑で署名した製品版（配った版・手元ビルド）だけ
import { app, autoUpdater as nativeUpdater, BrowserWindow, session } from "electron";
import electronUpdater from "electron-updater";
import { systemClock } from "@/foundation/core/clock";
import type { CoreProcess } from "@/foundation/desktop/app/coreProcess";
import { createOpenRequest } from "@/foundation/desktop/app/openRequest";
import { startupLog } from "@/foundation/desktop/app/startupLog";
import { mainWindow, showMainWindow } from "@/foundation/desktop/app/window";
import { sendEvent } from "@/foundation/desktop/ipc/register";
import { confirmForUpdate, flushWindows } from "@/foundation/desktop/leave/leaveWindows";
import { defineDesktopPart } from "@/foundation/desktop/parts";
import { noticeVersionOf } from "@shared/updates/state";
import type { UpdatesSnapshot } from "@shared/updates/types";
import { buildInfo, setAboutPanel } from "./buildInfo";
import { clearCacheIfBuildChanged } from "./cacheReset";
import { updatesArgs } from "./ipcArgs";
import { filesHeldReason } from "./updateModel";
import { createUpdateController, type UpdateController } from "./updater";

const info = buildInfo();
/** 印鑑で署名した製品版か（開発版・印鑑なしの版は、印鑑が違って更新を入れられないので確かめない） */
const supported = process.platform === "darwin" && app.isPackaged && (info.kind === "release" || info.kind === "local");

let controller: UpdateController | null = null;

/** 会議の録音（下の機能のメイン。読めないので src/app/desktop が setRecordingGate で渡す） */
interface RecordingGate {
  busy(): boolean;
  onBusy(fn: (busy: boolean) => void): () => void;
  /** 録り始めさせない理由（null = 自分の分を外す。ほかの持ち主の理由は残る） */
  setStartBlock(owner: "updates", reason: string | null): void;
}
let meetingRecording: RecordingGate | null = null;

/**
 * 会議の録音を渡す: ［更新して開き直す］は録音のコマンドが終わるまで待ち、入れ始めたら（Squirrel が確かめている間も）どの入口からも録り始めさせない
 * （動いている録音のコマンドの下でアプリが入れ替わるのを避けるため）
 */
export function setRecordingGate(gate: RecordingGate) {
  meetingRecording = gate;
}

const snapshot = (): UpdatesSnapshot => ({ build: info, supported, state: controller?.state() ?? { kind: "idle" } });

/** 知らせる新しい版（メニューバーの印。なければ null）と、変わったら受ける人 */
let notice: string | null = null;
const noticeListeners = new Set<(version: string | null) => void>();

const publish = () => {
  const value = snapshot();
  meetingRecording?.setStartBlock("updates", value.state.kind === "installing" ? "更新を入れています" : null);
  for (const win of BrowserWindow.getAllWindows()) sendEvent(win.webContents, "updates", "onState", value);
  const next = noticeVersionOf(value.state);
  if (next === notice) return;
  notice = next;
  for (const fn of noticeListeners) fn(next);
};

/**
 * 知らせる新しい版（設定の ⚙ の印と同じ決まり）が変わったら fn を呼ぶ（呼んだときにも今の値で 1 回呼ぶ）。
 * メニューバーの印・ツールチップ・メニューの先頭の行に使う（notifications は下の機能なので src/app/desktop がつなぐ）
 */
export function watchUpdateNotice(fn: (version: string | null) => void): () => void {
  noticeListeners.add(fn);
  fn(notice);
  return () => void noticeListeners.delete(fn);
}

/** electron-updater を用意して、様子の移り変わりの殻に渡す */
function createController(core: CoreProcess): UpdateController {
  const { autoUpdater } = electronUpdater;
  // 見つけてもすぐには取りに行かない（飛ばした版を取りに行かないため）。終了のときに黙って入れない（入れるのは［更新して開き直す］だけ）。
  // channel は代入しない（代入すると allowDowngrade が true になる。版の一覧は electron-builder.yml の detectUpdateChannel: false で latest-mac.yml の 1 つ）
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.logger = { info: () => {}, warn: (m: unknown) => startupLog(`更新: ${String(m)}`), error: (m: unknown) => startupLog(`更新: ${String(m)}`), debug: () => {} };
  return createUpdateController({
    port: autoUpdater,
    clock: systemClock,
    prefs: () => core.call("updates.settings"),
    running: () => core.lastAwake?.running ?? 0,
    onRunning: (fn) => core.on("awake", (needs) => fn(needs.running)),
    recording: () => meetingRecording?.busy() ?? false,
    onRecording: (fn) => meetingRecording?.onBusy(fn) ?? (() => {}),
    confirmLeave: confirmForUpdate,
    keepDrafts: flushWindows,
    publish,
    log: startupLog,
  });
}

/** 設定の「Kickoff について」を開く頼み（ウィンドウを作り直したばかりの画面は知らせを落とすので、画面が読み込んだときにも引く） */
const aboutRequest = createOpenRequest<true>({
  show: () => showMainWindow(),
  notify: () => sendEvent(mainWindow()?.webContents, "updates", "onOpenRequested"),
});

/** メニューの「アップデートを確認…」: メインのウィンドウに設定の「Kickoff について」を開かせ、確かめる（メニューバーのメニューからも。src/app/desktop が渡す） */
export function checkUpdatesFromMenu() {
  aboutRequest.request(true);
  void controller?.check(true);
}

export const updatesDesktop = defineDesktopPart({
  name: "updates",
  ipc: {
    updates: {
      snapshot: async () => snapshot(),
      check: async () => controller?.check(true),
      install: async () => controller?.requestInstall(),
      cancelInstall: async () => controller?.cancelInstall(),
      skip: async () => controller?.skip(),
      takeOpenRequest: async () => aboutRequest.take() !== null,
    },
  },
  argSchemas: updatesArgs,
  // 設定の「ストレージ」から消すとき（コアから呼ばれる）
  hostMethods: {
    "updates.clearPageCache": async () => {
      await session.defaultSession.clearCache();
      await session.defaultSession.clearCodeCaches({});
    },
    "updates.filesHeld": async () => (controller ? filesHeldReason(controller.state()) : null),
  },
  appMenu: [{ label: "アップデートを確認…", click: checkUpdatesFromMenu }],
  connectCore(core) {
    setAboutPanel(info);
    if (!supported) return;
    controller = createController(core);
    // 入れて開き直すとき、ウィンドウを閉じるのを止める部品（別ウィンドウの閉じ方を聞くなど）があると開き直せないので、ウィンドウを聞かずに閉じる
    nativeUpdater.on("before-quit-for-update", () => {
      for (const win of BrowserWindow.getAllWindows()) win.destroy();
    });
  },
  beforeLoad: () => (app.isPackaged ? clearCacheIfBuildChanged({ userData: app.getPath("userData"), info, clearCache: () => session.defaultSession.clearCache(), log: startupLog }) : Promise.resolve()),
  ready() {
    controller?.start();
  },
});
