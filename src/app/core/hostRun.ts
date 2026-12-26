// コアのプロセス（Electron の utilityProcess）の本体: init を待つ → OS の API → ログインシェルの PATH を裏で読み始める → startCore → ready。
// メインとのやり取りは RPC（rpc.ts。形は protocol.ts）、親とのつなぎが切れたら片付けて終わる（残ったコアがポートを持ち続けると、
// 次の起動が「ポートが使われている」で失敗するため）。startCore・OS の API・時計・終わり方は引数で受ける（テストは偽のコアで手順だけを試す）
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { errorMessage } from "@shared/foundation/errors";
import type { Core, CoreOptions } from "./types";
import type { HostPlatform } from "@/foundation/core/platform/types";
import type { CorePlatformParts } from "./platform";
import { waitForShellPath } from "@/foundation/core/system/exec";
import { startProcessRecording } from "@/foundation/core/diagnostics/processRecording";
import { startStallWatch, type StallRecord } from "@/foundation/core/system/stallWatch";
import { RPC_TIMEOUTS, timeoutOf, type AwakeNeeds, type CoreEvents, type CoreInit, type CoreMethods, type CoreToHost, type HostEvents, type HostMethods } from "@/foundation/core/host/protocol";
import { StartError } from "@/foundation/core/db/startFailure";
import type { RpcPort } from "@/foundation/core/host/ports";
import { createRpc } from "@/foundation/core/host/rpc";
import { hostDbWorker, remoteBrowser, remoteUpdates, remoteCipher, remoteMeetingRecording, remoteNotify } from "./hostRemote";

export interface CoreHostDeps {
  startCore: (opts: CoreOptions) => Promise<Core>;
  /** OS の APIを作る */
  platform: (init: CoreInit) => HostPlatform;
  /** 機能だけが使う OS の値を作る（音声認識の補助コマンドの場所は init から） */
  platformParts: (init: CoreInit, platform: HostPlatform) => CorePlatformParts;
  /** DB の控えを取る別スレッドのファイル（テストでは渡さない = 控えを取らない） */
  backupWorker?: string;
  /** DB を読むだけの別スレッドのファイル（テストでは渡さない = コアの接続で読む） */
  readWorker?: string;
  now: () => number;
  /** プロセスを終える（テストでは覚えるだけ） */
  exit: (code: number) => void;
  /** プロセスが始まった時刻・モジュールを読み終えた時刻（epoch ms） */
  timings: { processStart: number; modulesLoaded: number };
  /** SIGTERM を受ける（メインの child.kill() でも片付けてから終わる。テストでは渡さない） */
  onTerminate?: (fn: () => void) => void;
  /** 詰まりの見張りを始める（テストでは渡さない = 見張らない） */
  watchStalls?: (onStall: (record: StallRecord) => void) => () => void;
  /** ready を返したあとに 1 回（コンパイルキャッシュを書き出す。テストでは渡さない） */
  onReady?: () => void;
  /** 作業中の間、眠らせない理由を読み直す間隔（ms。既定 AWAKE_RECHECK_MS） */
  awakeRecheckMs?: number;
}

/**
 * 作業中の間、眠らせない理由を読み直す間隔。作業の終わりの知らせ（chat）は、実行の後片付け（作業中の数が減る）より先に流れるので、
 * 知らせのたびに読むだけでは、次に何か起きるまで「作業中」のまま残り、本体を眠らせなかった
 */
const AWAKE_RECHECK_MS = 2000;

/** 最初の init を待つ */
function nextInit(parent: RpcPort): Promise<CoreInit> {
  return new Promise((resolve) => {
    const off = parent.onMessage((m) => {
      const msg = m as { t?: unknown; init?: CoreInit };
      if (msg.t !== "init" || !msg.init) return;
      off();
      resolve(msg.init);
    });
  });
}

/** stalls.jsonl に書き足す（回すのはメインだけ。2 つのプロセスが同じ名前で回して消し合わないように） */
function appendStall(logsDir: string, record: StallRecord) {
  try {
    mkdirSync(logsDir, { recursive: true });
    appendFileSync(path.join(logsDir, "stalls.jsonl"), `${JSON.stringify(record)}\n`);
  } catch {
    // 記録が書けないだけ
  }
}

/** コアのプロセスを動かす（メインからの init で始め、ready / failed を返す） */
export async function runCoreHost(parent: RpcPort, deps: CoreHostDeps): Promise<void> {
  const init = await nextInit(parent);
  const post = (message: CoreToHost) => parent.post(message);
  const platform = deps.platform(init);
  // PATH: 前回の値を先に入れ、ログインシェルの読み直しは裏で始める（待つのは外部コマンドを起こす所だけ）
  waitForShellPath(platform.startShellPath(init.dataDir).ready);

  let core: Core | null = null;
  let closing: Promise<void> | null = null;
  let stopStalls = () => {};
  let awakeTimer: ReturnType<typeof setInterval> | null = null;
  let recording: Awaited<ReturnType<typeof startProcessRecording>> | null = null;
  const requireCore = () => {
    if (!core) throw new Error("Kickoff のコアはまだ準備中です");
    return core;
  };
  /** 片付けて終わる（何度呼ばれても 1 回だけ） */
  const closeAndExit = () =>
    (closing ??= (async () => {
      stopStalls();
      if (awakeTimer) clearInterval(awakeTimer);
      try {
        await core?.close();
      } catch (e) {
        console.error("[core] 片付けに失敗しました", e);
      }
      rpc.close("Kickoff のコアを閉じました");
      deps.exit(0);
    })());

  const rpc = createRpc<CoreMethods, HostMethods, CoreEvents, HostEvents>(parent, {
    timeoutOf: (method) => timeoutOf(RPC_TIMEOUTS, method),
    handlers: {
      // 答えを返してから終わる（答えより先にプロセスが消えると、メインは close の失敗として待ち切ってしまう）
      close: async () => void setImmediate(() => void closeAndExit()),
      ping: async () => deps.now(),
      "diagnostics.start": async () => {
        const c = requireCore();
        recording = await startProcessRecording({ bus: c.bus, databaseStats: () => c.databaseStats() });
      },
      "diagnostics.stop": async () => {
        const stop = recording;
        recording = null;
        if (!stop) throw new Error("コアの記録を始めていません");
        const { summary, profile } = await stop();
        return { summary, profile: profile ?? null };
      },
      "terminal.closeOwnedBy": async (owner) => requireCore().terminals.closeOwnedBy(owner),
      "terminal.countOwnedBy": async (owner) => requireCore().terminals.countOwnedBy(owner),
      runningChats: async () => requireCore().runningChats(),
      lingeringWork: async () => requireCore().lingeringWork(),
      workBeforeQuit: async () => requireCore().workBeforeQuit(),
      pauseForQuit: async (on) => requireCore().pauseForQuit(on),
      restoreOffer: async () => requireCore().restoreOffer(),
      "updates.settings": async () => {
        const settings = requireCore().settings();
        return { autoCheck: settings.auto_check_updates, skippedVersion: settings.skipped_update_version };
      },
      metrics: async () => {
        const m = process.memoryUsage();
        return { heapUsedMB: Math.round(m.heapUsed / 1048576), rssMB: Math.round(m.rss / 1048576) };
      },
    },
  });

  const stages: { dbCompacting?: number; dbOpened?: number; listening?: number } = {};
  try {
    core = await deps.startCore({
      dataDir: init.dataDir,
      port: init.port,
      staticDir: init.staticDir ?? undefined,
      drawioEditorDir: init.drawioEditorDir,
      terminalEnv: init.terminalEnv,
      platform,
      platformParts: deps.platformParts(init, platform),
      hostPid: init.hostPid,
      packaged: init.packaged,
      recoveredReason: init.recoveredReason,
      choice: init.choice,
      browser: remoteBrowser(rpc),
      clearBrowserCache: () => rpc.call("browserCache.clear"),
      updates: remoteUpdates(rpc),
      meetingRecording: { host: remoteMeetingRecording(rpc), recorderHelper: init.recorderHelper, diarizerHelper: init.diarizerHelper },
      secretCipher: remoteCipher(rpc),
      notify: remoteNotify(rpc),
      dbWorker: hostDbWorker(rpc, parent),
      backupWorker: deps.backupWorker,
      readWorker: deps.readWorker,
      diskUsageHelper: init.diskUsageHelper,
      onChildProcess: (note) => rpc.emit("children", note),
      onStage: (stage) => {
        stages[stage] = deps.now();
        // 詰め直しの間はコアが答えず、画面もまだ読み込めないので、メインがウィンドウに案内を出す
        if (stage === "dbCompacting") rpc.emit("compacting", null);
      },
    });
  } catch (e) {
    // メインは、控えに戻せる失敗ならどうするかを聞き、ほかは「Kickoff を起動できません」を出して終える（作り直さない）
    post({ t: "failed", message: errorMessage(e), failure: e instanceof StartError ? e.failure : null });
    rpc.close();
    deps.exit(1);
    return;
  }
  const started = core;

  // 眠らせない理由（作業中の数・スマホ連携）が変わったときだけメインへ（メインはバスを購読しない）。
  // 作業中の間は AWAKE_RECHECK_MS ごとにも読み直す（作業の終わりの知らせは、作業中の数が減るより先に流れるため）
  let lastAwake: AwakeNeeds | null = null;
  const reportAwake = () => {
    if (closing) return;
    const next = started.awakeNeeds();
    const running = next.running > 0;
    if (running && !awakeTimer) {
      awakeTimer = setInterval(reportAwake, deps.awakeRecheckMs ?? AWAKE_RECHECK_MS);
      awakeTimer.unref();
    } else if (!running && awakeTimer) {
      clearInterval(awakeTimer);
      awakeTimer = null;
    }
    if (lastAwake && lastAwake.running === next.running && lastAwake.mobileEnabled === next.mobileEnabled) return;
    lastAwake = next;
    rpc.emit("awake", next);
  };
  // 会議の録音のほかのアプリの上でも効くキー（メインが登録する。ウィンドウがなくても効くよう、設定はコアに置く）。変わったときだけ
  let lastHotkey: string | null | undefined;
  const reportHotkey = () => {
    const next = started.settings().meeting_recording_hotkey;
    if (closing || next === lastHotkey) return;
    lastHotkey = next;
    rpc.emit("meetingRecording.hotkey", next);
  };
  started.bus.subscribe((e) => {
    if (e.type !== "settings") return;
    reportAwake();
    reportHotkey();
  });
  started.turns.onTurnStarted(reportAwake);
  started.turns.onTurnEnded(reportAwake);
  // メニューバーの材料は変わったときだけ（起動直後の分は ready のあとに送る。コアを作り直したときも、新しいコアが ready のあとに送り直す）
  started.menubar.onChange((snapshot) => {
    if (!closing) rpc.emit("notifications.menubar", snapshot);
  });

  // コアのイベントループの詰まり（メインと同じ見張り。書き足すのはコア、最近の分はメインへも送って診断に入れる）
  if (deps.watchStalls) {
    stopStalls = deps.watchStalls((record) => {
      appendStall(init.logsDir, record);
      rpc.emit("stall", record);
    });
  }

  const now = deps.now();
  post({
    t: "ready",
    ready: {
      token: started.token,
      localUrl: started.localUrl,
      pid: process.pid,
      databaseMark: started.databaseMark,
      timings: { processStart: deps.timings.processStart, modulesLoaded: deps.timings.modulesLoaded, dbOpened: stages.dbOpened ?? now, listening: stages.listening ?? now },
    },
  });
  reportAwake();
  reportHotkey();
  rpc.emit("notifications.menubar", started.menubar.snapshot());
  deps.onReady?.();
  deps.onTerminate?.(() => void closeAndExit());
  // メインが消えた（つなぎが切れた）ら、自分も片付けて終わる
  parent.onClose(() => void closeAndExit());
}

/** 本物の詰まりの見張り（コアのプロセスの分） */
export const coreStallWatch = (onStall: (record: StallRecord) => void) => startStallWatch({ process: "core", onStall });
