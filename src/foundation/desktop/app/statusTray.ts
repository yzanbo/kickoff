// メニューバーの項目の API（Mac）: 補助コマンド kickoff-menubar（native/kickoff-menubar/main.swift）を起動し、標準入出力の 1 行 1 JSON で話す。
// 何を描くか・メニューに何を並べるかは機能（notifications の desktop）が決めて渡し、ここは送る・受ける・落ちたら起こし直すだけ（土台は機能の言葉を持たない）。
// Electron の Tray を使わないのは、メニューバーの実際の明るさに合わせた色の絵と、16 色より多い色の文字を出せないため。
//
// 起動は utilityProcess でなく child_process の spawn: utilityProcess は Node の JavaScript を動かすもので、Swift の実行ファイルは起動できない。
// 決まり「子のプロセスは utilityProcess」は Node のスクリプトを ELECTRON_RUN_AS_NODE で動かさないためのもので、実行ファイルには当たらない
// （音声認識の補助コマンド kickoff-speech もコアが spawn する）。Electron に依らないので、テストは偽のプロセスで流す
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { errorMessage } from "@shared/foundation/errors";
import { systemClock, type Clock, type TimerHandle } from "@/foundation/core/clock";
import { CRASH_HISTORY_MS, restartDelay } from "./coreRestart";

/** 動いている補助コマンド 1 つ（テストでは偽物を渡す） */
export interface HelperProcess {
  /** 1 行書く（終わったあとに書いても投げない） */
  writeLine(line: string): void;
  /** 標準入力を閉じる（補助コマンドは閉じたらすぐ終わる） */
  end(): void;
  onLine(fn: (line: string) => void): void;
  onStderr(fn: (line: string) => void): void;
  /** 終わった（起動できなかったときも 1 回だけ。error は起動できなかった理由） */
  onExit(fn: (detail: { code: number | null; signal: string | null; error: Error | null }) => void): void;
}

/** 本物の補助コマンドを起動する */
function spawnHelper(file: string): HelperProcess {
  const child = spawn(file, [], { stdio: ["pipe", "pipe", "pipe"] });
  // 補助コマンドが落ちたあとに書くと EPIPE が届く。受けないとメインのプロセスが例外で落ちる
  child.stdin.on("error", () => {});
  let exited = false;
  const exitListeners: Parameters<HelperProcess["onExit"]>[0][] = [];
  const finish = (detail: Parameters<Parameters<HelperProcess["onExit"]>[0]>[0]) => {
    if (exited) return;
    exited = true;
    // こちらの書く側（標準入力）も閉じる（補助コマンドの子が標準入力を受け継いでいても、終わったものとして残さない）
    child.stdin.destroy();
    for (const fn of exitListeners) fn(detail);
  };
  child.on("error", (error) => finish({ code: null, signal: null, error }));
  child.on("exit", (code, signal) => finish({ code, signal, error: null }));
  return {
    writeLine(line) {
      if (!exited && child.stdin.writable) child.stdin.write(`${line}\n`);
    },
    end: () => child.stdin.end(),
    onLine: (fn) => void createInterface({ input: child.stdout }).on("line", fn),
    onStderr: (fn) => void createInterface({ input: child.stderr }).on("line", fn),
    onExit: (fn) => void exitListeners.push(fn),
  };
}

export interface StatusTrayOptions {
  /** 補助コマンドの場所（environment.ts の MENUBAR_HELPER） */
  helper: string;
  /** 補助コマンドから届いた 1 行の JSON（読めない行は記録に書いて渡さない。中身を確かめるのは機能） */
  onMessage(message: unknown): void;
  log(message: string): void;
  clock?: Clock;
  /** 起動の仕方（テストで偽物を渡す） */
  start?: (helper: string) => HelperProcess;
  /** ファイルがあるか（テストで差し替える） */
  exists?: (file: string) => boolean;
}

export interface StatusTray {
  /** いまの見た目とメニューを送る（前に送ったものと同じなら送らない。起こし直したら最後のものを送り直す） */
  show(state: object): void;
  /** その場かぎりの指示を送る（覚えず、起こし直しても送り直さない。動いていなければ捨てる） */
  post(message: object): void;
  /** 止める（終了が決まったとき。もう起こし直さない） */
  close(): void;
}

/**
 * メニューバーの項目を出す。補助コマンドがない・起動できないときは記録に書いて静かに諦める（アプリは動き続ける）。
 * 落ちたらコアと同じ間（coreRestart.ts の restartDelay。5 分に 3 回落ちたら止める）を空けて起こし直す
 */
export function createStatusTray(options: StatusTrayOptions): StatusTray {
  const clock = options.clock ?? systemClock;
  const start = options.start ?? spawnHelper;
  if (!(options.exists ?? existsSync)(options.helper)) {
    options.log(`メニューバーの補助コマンドがありません（${options.helper}）。メニューバーにアイコンを出しません`);
    return { show: () => {}, post: () => {}, close: () => {} };
  }
  let proc: HelperProcess | null = null;
  /** 最後に頼まれた指示（JSON の 1 行。起こし直したら送り直す） */
  let latest: string | null = null;
  /** いまの補助コマンドに最後に送った指示（同じなら送らない） */
  let sent: string | null = null;
  let closed = false;
  let crashTimes: number[] = [];
  let restartTimer: TimerHandle | null = null;

  const send = () => {
    if (!proc || latest === null || latest === sent) return;
    sent = latest;
    proc.writeLine(latest);
  };

  const launch = () => {
    restartTimer = null;
    if (closed) return;
    const current = start(options.helper);
    proc = current;
    sent = null;
    current.onLine((line) => {
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        options.log(`メニューバーの補助コマンドから読めない行が届きました: ${line.slice(0, 200)}`);
        return;
      }
      options.onMessage(message);
    });
    current.onStderr((line) => options.log(`メニューバーの補助コマンド: ${line}`));
    current.onExit(({ code, signal, error }) => {
      if (proc === current) proc = null;
      if (closed) return;
      // 起動できない（実行の許可がない・壊れている）なら、何度起こしても同じなので諦める
      if (error) {
        options.log(`メニューバーの補助コマンドを起動できません: ${errorMessage(error)}`);
        return;
      }
      const now = clock.now();
      crashTimes = [...crashTimes.filter((t) => now - t < CRASH_HISTORY_MS), now];
      const delay = restartDelay(crashTimes, now);
      options.log(`メニューバーの補助コマンドが終わりました（code=${code} signal=${signal}）${delay === null ? "。続けて落ちたので起こし直しません" : ""}`);
      if (delay !== null) restartTimer = clock.setTimeout(launch, delay);
    });
    send();
  };

  launch();
  return {
    show(state) {
      latest = JSON.stringify(state);
      send();
    },
    post(message) {
      proc?.writeLine(JSON.stringify(message));
    },
    close() {
      closed = true;
      clock.clearTimeout(restartTimer);
      restartTimer = null;
      proc?.end();
      proc = null;
    },
  };
}
