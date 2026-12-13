// メインと録音のコマンドのつながり（UNIX ソケットに role main でつなぎ、10 秒ごとに送り、届いた知らせで様子を移す）。
// コアとは別につなぐ（コアが止まっても、メニューバーの経過と停止・⌘Q の確かめをメインだけで出すため）。様子の移り変わりは recorderModel.ts
import net from "node:net";
import path from "node:path";
import { readFile } from "node:fs/promises";
import type { Clock, TimerHandle } from "@/foundation/core/clock";
import {
  canTalkToRecorder,
  encodeRecorderRequest,
  RECORDER_PING_MS,
  RECORDER_PROTOCOL_VERSION,
  RECORDER_SECRET_FILE,
  RECORDER_SOCKET_NAME,
  recorderLineReader,
  type RecorderRequest,
} from "@shared/meetingRecording/recorderProtocol";
import { recorderAlive, sessionAfter, type RecorderSession } from "./recorderModel";

/** つながりが切れてから、つなぎ直すまで（録音のコマンドが固まった相手として切ったとき・メインが一時固まったとき） */
const RECONNECT_MS = 1000;

export interface RecorderLinkOptions {
  /** 会議の録音のフォルダ（ソケットと合言葉のファイルがある） */
  dir: string;
  clock: Clock;
  log(message: string): void;
  /** 様子かつながりが変わった */
  onChange(): void;
}

export function createRecorderLink(opts: RecorderLinkOptions) {
  let socket: net.Socket | null = null;
  let session: RecorderSession | null = null;
  let lastHeardAt: number | null = null;
  let pingTimer: TimerHandle | null = null;
  let connecting: Promise<boolean> | null = null;
  /** 自分で閉じた（終了のときの切り離し）。つなぎ直さない */
  let detached = false;
  const waiters = new Set<() => void>();

  const changed = () => {
    opts.onChange();
    for (const fn of [...waiters]) fn();
  };

  const send = (request: RecorderRequest): boolean => (socket && !socket.destroyed ? socket.write(encodeRecorderRequest(request)) : false);

  const stopPing = () => {
    opts.clock.clearInterval(pingTimer);
    pingTimer = null;
  };

  // 10 秒ごとに送り、録音のコマンドから 30 秒何も届かなければ固まったと見て切る（切れたらつなぎ直す）
  const startPing = (s: net.Socket) => {
    stopPing();
    pingTimer = opts.clock.setInterval(() => {
      if (!recorderAlive(lastHeardAt, opts.clock.now())) {
        opts.log("会議の録音のコマンドから知らせが届かないので、つなぎ直します");
        s.destroy();
        return;
      }
      send({ type: "ping" });
    }, RECORDER_PING_MS);
  };

  /** 切れたあと: 録音中なら 1 回つなぎ直し、つながらなければ録音のコマンドが終わった（落ちた）と見る */
  const afterClosed = () => {
    stopPing();
    changed();
    if (detached || !session) return;
    opts.clock.setTimeout(() => {
      if (detached) return;
      void connect().then((ok) => {
        if (ok || detached) return;
        session = null;
        changed();
      });
    }, RECONNECT_MS);
  };

  async function attempt(): Promise<boolean> {
    if (socket) return true;
    const secret = await readFile(path.join(opts.dir, RECORDER_SECRET_FILE), "utf8").then((s) => s.trim(), () => null);
    if (!secret) return false;
    return new Promise((resolve) => {
      const s = net.createConnection(path.join(opts.dir, RECORDER_SOCKET_NAME));
      const read = recorderLineReader();
      let welcomed = false;
      /** 話せる相手と分かって、使うつながりにした */
      let linked = false;
      s.setEncoding("utf8");
      s.on("connect", () => s.write(encodeRecorderRequest({ type: "hello", version: RECORDER_PROTOCOL_VERSION, role: "main", secret })));
      s.on("data", (chunk: string) => {
        const now = opts.clock.now();
        for (const event of read(chunk)) {
          lastHeardAt = now;
          if (event.type === "denied") {
            opts.log("会議の録音のコマンドが合言葉を断りました");
            s.destroy();
            return;
          }
          if (event.type === "welcome" && !welcomed) {
            welcomed = true;
            // 話せない古い形には、どの形でも変えない最小の指示だけを送る（そこまでを保存して止まる）
            if (!canTalkToRecorder(event.version)) {
              opts.log(`会議の録音のコマンドの形 ${event.version} とは話せないので、止めます`);
              s.end(encodeRecorderRequest({ type: "stop" }));
              return;
            }
            socket = s;
            linked = true;
            detached = false;
            startPing(s);
            resolve(true);
          }
          session = sessionAfter(session, event, now);
          changed();
        }
      });
      s.on("error", (e: NodeJS.ErrnoException) => {
        // ソケットがない・受け手がいないのは、録音のコマンドが動いていないだけ
        if (e.code !== "ENOENT" && e.code !== "ECONNREFUSED") opts.log(`会議の録音のコマンドとつなげません: ${e.message}`);
      });
      s.on("close", () => {
        if (socket === s) socket = null;
        if (!linked) return resolve(false);
        afterClosed();
      });
    });
  }

  /** つなぐ（動いていなければ false。つないでいれば何もしない） */
  const connect = (): Promise<boolean> => (connecting ??= attempt().finally(() => (connecting = null)));

  return {
    connect,
    send,
    session: () => session,
    /** つながっていて、知らせが届いている */
    alive: () => socket !== null && recorderAlive(lastHeardAt, opts.clock.now()),
    /** 様子が pred になるまで待つ（ms を過ぎたら待つのをやめる）。なったら true */
    until(pred: (s: RecorderSession | null) => boolean, ms: number): Promise<boolean> {
      if (pred(session)) return Promise.resolve(true);
      return new Promise((resolve) => {
        const done = (ok: boolean) => {
          waiters.delete(check);
          opts.clock.clearTimeout(timer);
          resolve(ok);
        };
        const check = () => {
          if (pred(session)) done(true);
        };
        const timer = opts.clock.setTimeout(() => done(false), ms);
        waiters.add(check);
      });
    },
    /** 録音を止めずに、つながりだけを閉じる（終了のとき。録音のコマンドは 3 分待ち、開き直した Kickoff がつなぎ直す） */
    detach() {
      detached = true;
      stopPing();
      socket?.end();
      socket = null;
    },
  };
}

export type RecorderLink = ReturnType<typeof createRecorderLink>;
