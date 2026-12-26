// コアのプロセスを組み立てる: 起動の値（init）・コアから呼ばれるメインの受け手（キーチェーンの鍵と、機能の部品の受け手 = 埋め込みブラウザ）・コアからの知らせの行き先
// （通知・詰まり）・様子の配り先（コアの状態の知らせの IPC core.onState）
import path from "node:path";
import { app, BrowserWindow } from "electron";
import { recordCoreStall } from "@/foundation/desktop/app/stalls";
import type { IpcHandlers } from "@/foundation/desktop/ipc/register";
import { notifyFromCore } from "@/foundation/desktop/app/notifications";
import { desktopPlatform, hostPlatform } from "@/foundation/desktop/platform/index";
import { COMPILE_CACHE_ARG } from "@/foundation/core/system/compileCache";
import { prefixedHandlers, type Prefixed } from "@/foundation/core/host/protocol";
import { SECRET_METHODS, type SecretCipher } from "@/foundation/core/system/sealedSecret";
import { stopChildElectronApps } from "./childApps";
import { prepareCoreCompileCache } from "./compileCache";
import { broadcast } from "./popouts";
import { CoreProcess, type HostHandlers } from "./coreProcess";
import { CORE_FILE, DB_WORKER_FILE, DRAWIO_EDITOR_DIR, RENDERER_DIR, SPEECH_HELPER, RECORDER_HELPER, DIARIZER_HELPER, DISK_USAGE_HELPER } from "./environment";
import { logsDir } from "./logs";
import { safeStorageCipher } from "./secretCipher";
import { rerunCore, restoreLatestBackup, type RestoreGate, type RestoreInUseDeps } from "./restoreInUse";
import { askSheet, type SheetQuestion } from "./sheet";
import { askStartFailure } from "./startFailureAsk";
import { startupLog } from "./startupLog";
import { isQuitting, mainWindow } from "./window";
import { showPreparing } from "./preparingPage";

/** 使っている最中に控えに戻すとき、ターミナルなどから起動した Electron のアプリが終わるのを待つ上限 */
const CHILD_APPS_WAIT_MS = 3000;

/** コアから呼ばれるメインの受け手のうち、機能の部品が出すもの（埋め込みブラウザの操作。土台が持つのは DB のパスワード・API キーの暗号化） */
type FeatureHostHandlers = Omit<HostHandlers, keyof Prefixed<"secret", SecretCipher>>;

/** コアのプロセスの起動の引数（コンパイルキャッシュの場所。保存先の compile-cache の下の、いまの版・ビルドのフォルダ） */
function coreCacheArgs(): string[] {
  const dir = prepareCoreCompileCache({ userData: app.getPath("userData"), chunksDir: path.join(path.dirname(CORE_FILE), "chunks"), appVersion: app.getVersion() });
  return [`${COMPILE_CACHE_ARG}${dir}`];
}

/** コアのプロセスを作る（まだ起動しない。start で fork する）。holdAsking = 起動できなくても、いまは聞かない（会議の録音中。DB を入れ替えると、録っている音の行き先を失う。録り終えて書いている間は、書き終えるのを待ってから答える） */
export function createCoreProcess(opts: { port: number; devUrl: string | undefined; hostMethods: Partial<FeatureHostHandlers>; holdAsking: () => Promise<boolean> }): CoreProcess {
  /** 次にコアが起きるまで待つ（起きていない間に作ったウィンドウは、画面を配る相手がいない） */
  const nextReady = () =>
    new Promise<void>((resolve) => {
      const off = core.onState((state) => {
        if (state !== "ready") return;
        off();
        resolve();
      });
    });
  const core: CoreProcess = new CoreProcess({
    file: CORE_FILE,
    // コアのコンパイルキャッシュの場所（init は本体を読んだあとに届くので、起動の引数で渡す）
    args: coreCacheArgs(),
    dbWorkerFile: DB_WORKER_FILE,
    init: (recoveredReason, choice) => ({
      dataDir: app.getPath("userData"),
      port: opts.port,
      // 開発時は electron-vite の dev サーバーが画面を配り、製品版はコアが配る
      staticDir: opts.devUrl ? null : RENDERER_DIR,
      drawioEditorDir: DRAWIO_EDITOR_DIR,
      // 内蔵ターミナルのシェルに、どちらの Kickoff のターミナルかを渡す（npm run install-app が、製品版のターミナルから流されたのを見分ける）
      terminalEnv: { KICKOFF_TERMINAL_OF: app.isPackaged ? "production" : "development" },
      speechHelper: SPEECH_HELPER,
      recorderHelper: RECORDER_HELPER,
      diarizerHelper: DIARIZER_HELPER,
      diskUsageHelper: DISK_USAGE_HELPER,
      hostPid: process.pid,
      packaged: app.isPackaged,
      logsDir: logsDir(),
      hostStartedAt: performance.timeOrigin,
      recoveredReason,
      choice,
    }),
    ask: async (failure, starting) => {
      if (await opts.holdAsking()) return "unavailable";
      const ask = (question: SheetQuestion) => askSheet(question, starting ? undefined : nextReady);
      return askStartFailure(failure, starting, { ask, hasWindow: () => mainWindow() !== undefined, isQuitting, quit: () => app.quit() });
    },
    onReplaced: () => {
      for (const win of BrowserWindow.getAllWindows()) win.webContents.reload();
    },
    // 機能の受け手は部品を合わせたもの（mergeParts。並べ忘れた受け手は、呼ばれたときに RPC が「知らない呼び出し」で断る）
    handlers: { ...opts.hostMethods, ...prefixedHandlers("secret", safeStorageCipher, SECRET_METHODS) } as HostHandlers,
    onState: (state) => {
      startupLog(`コアの様子: ${state}`);
      // 開いている画面（メインのウィンドウ・別ウィンドウ）すべてに知らせる
      broadcast("core", "onState", { state });
    },
    log: startupLog,
    host: hostPlatform,
  });
  // 通知を出すかはコアが決め、Mac の通知はここで出す（notifications/notifications.ts）
  core.on("notify", notifyFromCore);
  core.on("stall", recordCoreStall);
  core.on("compacting", showPreparing);
  return core;
}

/** コアの状態の知らせの操作（IPC の core。foundationPart.ts の coreDesktop） */
export function coreIpcHandlers(core: CoreProcess, restoreGate: RestoreGate): IpcHandlers["core"] {
  const deps: RestoreInUseDeps = { core, gate: restoreGate, ask: askSheet, stopChildApps: () => stopChildElectronApps(CHILD_APPS_WAIT_MS, hostPlatform, desktopPlatform) };
  return {
    state: () => ({ state: core.state }),
    restart: () => core.restart(),
    wait: () => core.wait(),
    restoreBackup: () => restoreLatestBackup(deps),
    rerun: () => rerunCore(deps),
  };
}
