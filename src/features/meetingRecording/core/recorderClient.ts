// コアと録音のコマンドのつながり（UNIX ソケットに role core でつなぎ、10 秒ごとに送る。30 秒何も届かなければ固まったと見て切る）。
// メインも別につなぐ（desktop/recorderLink.ts）。コアは区切り・状態を受けて文字にし、止めるなどの頼みを送る。テストは connect を偽物に替える
import net from "node:net";
import path from "node:path";
import { readFile } from "node:fs/promises";
import type { Clock } from "@/foundation/core/clock";
import {
  canTalkToRecorder,
  encodeRecorderRequest,
  RECORDER_PING_MS,
  RECORDER_PROTOCOL_VERSION,
  RECORDER_SECRET_FILE,
  RECORDER_SILENCE_MS,
  RECORDER_SOCKET_NAME,
  recorderLineReader,
  type RecorderEvent,
  type RecorderRequest,
} from "@shared/meetingRecording/recorderProtocol";

export interface RecorderHandlers {
  /** 届いた知らせ（welcome が最初に届く） */
  onEvent(event: RecorderEvent): void;
  /** 切れた（録音のコマンドが終わった・固まった・コアが閉じた） */
  onClose(): void;
  /** 話せない古い形の録音のコマンドだった（つながらずに null を返す前に呼ぶ。止めるのはメイン。ノートに「Kickoff の作り直しで止まりました」を出すため） */
  onIncompatible(version: number): void;
}

export interface RecorderConnection {
  send(request: RecorderRequest): boolean;
  close(): void;
}

/** 録音のコマンドにつなぐ（動いていない・話せない形なら null） */
export type RecorderConnect = (handlers: RecorderHandlers) => Promise<RecorderConnection | null>;

/** 会議の録音のフォルダのソケットにつなぐ（合言葉はメインが書いた recorder.secret から読む: コアが作り直されても、動いている録音のコマンドにつなぎ直すため） */
export function socketRecorderConnect(dir: string, clock: Clock, log: (message: string) => void): RecorderConnect {
  return async (handlers) => {
    const secret = await readFile(path.join(dir, RECORDER_SECRET_FILE), "utf8").then((s) => s.trim(), () => null);
    if (!secret) return null;
    return new Promise((resolve) => {
      const s = net.createConnection(path.join(dir, RECORDER_SOCKET_NAME));
      const read = recorderLineReader();
      let linked = false;
      let lastHeard = clock.now();
      const send = (request: RecorderRequest) => (!s.destroyed ? s.write(encodeRecorderRequest(request)) : false);
      const ping = clock.setInterval(() => {
        if (clock.now() - lastHeard > RECORDER_SILENCE_MS) {
          log("会議の録音のコマンドから知らせが届かないので、切ります");
          s.destroy();
          return;
        }
        send({ type: "ping" });
      }, RECORDER_PING_MS);
      s.setEncoding("utf8");
      s.on("connect", () => s.write(encodeRecorderRequest({ type: "hello", version: RECORDER_PROTOCOL_VERSION, role: "core", secret })));
      s.on("data", (chunk: string) => {
        lastHeard = clock.now();
        for (const event of read(chunk)) {
          if (event.type === "denied") {
            log("会議の録音のコマンドが合言葉を断りました");
            s.destroy();
            return;
          }
          if (event.type === "welcome" && !linked) {
            // 話せない古い形は、メインがどの形でも変えない stop を送って止める（コアは話さない）
            if (!canTalkToRecorder(event.version)) {
              handlers.onIncompatible(event.version);
              s.destroy();
              return;
            }
            linked = true;
            resolve({ send, close: () => s.end() });
          }
          if (linked) handlers.onEvent(event);
        }
      });
      s.on("error", (e: NodeJS.ErrnoException) => {
        if (e.code !== "ENOENT" && e.code !== "ECONNREFUSED") log(`会議の録音のコマンドとつなげません: ${e.message}`);
      });
      s.on("close", () => {
        clock.clearInterval(ping);
        if (!linked) return resolve(null);
        handlers.onClose();
      });
    });
  };
}
