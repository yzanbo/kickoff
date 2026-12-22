// コアのプロセス 1 つ分: utilityProcess を fork し、RPC をつなぎ、init を送って ready / failed / exit を待つ（作り直しは coreProcess.ts）
import { utilityProcess, type MessagePortMain, type UtilityProcess } from "electron";
import { sleep } from "@shared/foundation/time";
import type { CoreState } from "@shared/foundation/ipc";
import type { CoreEvents, CoreInit, CoreMethods, CoreReady, HostEvents, HostMethods, HostToCore, RecoveredReason } from "@/foundation/core/host/protocol";
import { RPC_TIMEOUTS, timeoutOf } from "@/foundation/core/host/protocol";
import type { RpcPort } from "@/foundation/core/host/ports";
import { createRpc, type CoreRpc } from "@/foundation/core/host/rpc";
import type { RestoreChoice } from "@/foundation/core/db/restore";
import type { StartFailure } from "@/foundation/core/db/startFailure";
import type { HostPlatform } from "@/foundation/core/platform/types";
import type { Clock } from "@/foundation/core/clock";
import { signalProcess } from "./processes";

/** 応答しないコアを SIGTERM で止めてから SIGKILL を送るまで */
const CORE_KILL_WAIT_MS = 3_000;

/** コア → メインの呼び出し（埋め込みブラウザ・キーチェーンの鍵）の中身。DB ワーカーは見張り役が持つ */
export type HostHandlers = Omit<HostMethods, "dbWorker.spawn" | "dbWorker.kill">;

/** 起動できないときの答え。later = 何もしない（起動のときは終了する）/ unavailable = 聞けない（選べるものがない・会議の録音中・終了の片付け中） */
export type FailureAnswer = RestoreChoice | "later" | "unavailable";

/** コアが起動できずに終えた（failure = 原因と選べるもの。起動の途中で落ちたときは null） */
export class CoreStartError extends Error {
  /** 利用者に聞いて、何もしないを選んだ（もう一度「起動できません」を出さない） */
  answered = false;
  constructor(message: string, readonly failure: StartFailure | null) {
    super(message);
  }
}

/** 見張り役（coreProcess.ts）の起動の値 */
export interface CoreProcessOptions {
  /** ビルドの out/main/core.js */
  file: string;
  /** 起動の引数（コンパイルキャッシュの場所） */
  args: string[];
  /** DB ワーカー（out/main/dbWorker.js。作るのはメイン、話すのはコア） */
  dbWorkerFile: string;
  /** 起動の値（作り直すたびに作る。recoveredReason は前のコアの終わり方、choice は DB を開く前の入れ替え） */
  init: (recoveredReason: RecoveredReason, choice: RestoreChoice | null) => CoreInit;
  /** 起動できないとき、どうするかを利用者に聞く（starting = アプリの起動のとき） */
  ask: (failure: StartFailure, starting: boolean) => Promise<FailureAnswer>;
  /** 起こし直したコアの DB が、前のコアのものから入れ替わった（開いている画面は前の DB のものなので、読み込み直す） */
  onReplaced: () => void;
  handlers: HostHandlers;
  /** 様子が変わった（コアの状態の知らせ・眠らせない・起動の記録） */
  onState: (state: CoreState) => void;
  /** 起動の記録に書く */
  log: (message: string) => void;
  /** プロセスの表と生き死に（落ちたときに止める子を確かめる・止める） */
  host: Pick<HostPlatform, "processTable" | "alive">;
  /** 時計（作り直しの待ち・応答の見張り・終わりの待ち。既定は本物） */
  clock?: Clock;
}



/** utilityProcess の子を RpcPort の形に包む（メインの側。閉じた = 子が終わった） */
function childPort(child: UtilityProcess): RpcPort {
  return {
    post: (message, transfer) => child.postMessage(message, (transfer ?? []) as MessagePortMain[]),
    onMessage: (fn) => {
      const listener = (m: unknown) => fn(m, []);
      child.on("message", listener);
      return () => void child.off("message", listener);
    },
    onClose: (fn) => {
      child.once("exit", () => fn());
      return () => {};
    },
  };
}

export interface CoreChild {
  child: UtilityProcess;
  rpc: CoreRpc;
  /** ready を受けた（failed・起動の途中の exit なら失敗） */
  ready: Promise<CoreReady>;
  /** プロセスが終わった */
  exited: Promise<void>;
}

/** コアを fork する（handlers: コアから呼ばれる受け手。onExit: 終わった。afterReady は ready のあとに終わった = 落ちた・止めた。failed を返したあとの終了は、起動できなかっただけなので入れない） */
export function forkCore(opts: {
  file: string;
  args: string[];
  handlers: (child: UtilityProcess) => HostMethods;
  init: CoreInit;
  onExit: (code: number, afterReady: boolean) => void;
}): CoreChild {
  const child = utilityProcess.fork(opts.file, opts.args, {
    serviceName: "Kickoff Core",
    stdio: "inherit",
    env: process.env,
    execArgv: ["--disable-warning=ExperimentalWarning"],
  });
  const port = childPort(child);
  const rpc = createRpc<HostMethods, CoreMethods, HostEvents, CoreEvents>(port, { timeoutOf: (method) => timeoutOf(RPC_TIMEOUTS, method), handlers: opts.handlers(child) });
  let resolveExit!: () => void;
  const exited = new Promise<void>((resolve) => (resolveExit = resolve));
  const ready = new Promise<CoreReady>((resolve, reject) => {
    let settled = false;
    let started = false;
    port.onMessage((m) => {
      const msg = m as { t?: string; ready?: CoreReady; message?: string; failure?: StartFailure | null };
      if (settled) return;
      if (msg.t === "ready" && msg.ready) {
        settled = true;
        started = true;
        resolve(msg.ready);
      } else if (msg.t === "failed") {
        settled = true;
        reject(new CoreStartError(msg.message ?? "コアを起動できません", msg.failure ?? null));
      }
    });
    child.once("exit", (code) => {
      resolveExit();
      if (!settled) {
        settled = true;
        reject(new CoreStartError(`コアのプロセスが起動の途中で終わりました（終了コード ${code}）`, null));
      }
      opts.onExit(code, started);
    });
    child.postMessage({ t: "init", init: opts.init } satisfies HostToCore);
  });
  return { child, rpc, ready, exited };
}

/** 動いているコアを止めて、終わるのを待つ（SIGTERM で終わらなければ SIGKILL） */
export async function killCore(child: UtilityProcess, exited: Promise<void>): Promise<void> {
  child.kill();
  const done = await Promise.race([exited.then(() => true), sleep(CORE_KILL_WAIT_MS).then(() => false)]);
  if (!done && child.pid) signalProcess({ pid: child.pid, group: false }, "SIGKILL");
  await exited;
}
