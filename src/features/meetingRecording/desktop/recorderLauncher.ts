// 録音のコマンドを起こして切り離す。新しいプロセスのまとまり（detached）で起こし、標準入出力はつながず（ログは録音のコマンドが <id>/recorder.log に書く）、
// 合言葉だけを標準入出力とは別のパイプ（fd 3）で 1 回渡し、メインは待たない（unref）。端末の Ctrl+C・メインの終了・コアが落ちたときの片付けで、
// 一緒に止まったり、閉じた出力に書いて落ちたりしないようにする（macOS には setsid のコマンドがないので Node の detached を使う）
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Writable } from "node:stream";
import { canTalkToRecorder, RECORDER_SECRET_FILE, RECORDER_STATE_FILE, recorderArgs } from "@shared/meetingRecording/recorderProtocol";
import type { MeetingRecordingSource } from "@shared/meetingRecording/types";

/** version を聞いて答えを待つ上限（ms） */
const VERSION_TIMEOUT_MS = 10_000;

/** 会議の録音のフォルダを、ほかの利用者が入れない形で用意する（区切りの音声・ソケット・合言葉を置くため） */
async function prepareFolder(dir: string) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await chmod(dir, 0o700);
}

/** 録音のコマンドが名乗るやり取りの形のバージョン（答えなければ null） */
function recorderVersion(helper: string): Promise<number | null> {
  return new Promise((resolve) => {
    execFile(helper, ["version"], { timeout: VERSION_TIMEOUT_MS }, (error, stdout) => {
      if (error) return resolve(null);
      try {
        const version = (JSON.parse(stdout) as { protocol?: unknown }).protocol;
        resolve(typeof version === "number" ? version : null);
      } catch {
        resolve(null);
      }
    });
  });
}

/** 合言葉を新しく作ってファイルに書く（0600。書きかけを読ませないよう、別の名前に書いてから置き換える） */
async function writeSecret(dir: string): Promise<string> {
  const secret = randomBytes(32).toString("base64url");
  const file = path.join(dir, RECORDER_SECRET_FILE);
  await writeFile(`${file}.tmp`, secret, { mode: 0o600 });
  await chmod(`${file}.tmp`, 0o600);
  await rename(`${file}.tmp`, file);
  return secret;
}

export interface LaunchedRecorder {
  pid: number;
  /** 終わった（メインが動いている間だけ届く。切り離しているので、メインが終わっても録音のコマンドは続く） */
  exited: Promise<void>;
}

/** 録音のコマンドを起こす（形が合わない・起こせなければ投げる。録り始めたかは、つないで確かめる） */
export async function launchRecorder(opts: { helper: string; dir: string; id: string; source: MeetingRecordingSource; watch: string[]; dev: boolean }): Promise<LaunchedRecorder> {
  await prepareFolder(opts.dir);
  const version = await recorderVersion(opts.helper);
  if (version === null || !canTalkToRecorder(version)) throw new Error("会議の録音のコマンドがこの Kickoff と合いません。Kickoff を入れ直してください");
  const secret = await writeSecret(opts.dir);
  const child = spawn(opts.helper, recorderArgs({ dir: opts.dir, id: opts.id, source: opts.source, watch: opts.watch, dev: opts.dev }), {
    detached: true,
    stdio: ["ignore", "ignore", "ignore", "pipe"],
  });
  const exited = new Promise<void>((resolve) => {
    child.once("exit", () => resolve());
    child.once("error", () => resolve());
  });
  const pipe = child.stdio[3] as Writable | null;
  // 録音のコマンドが読む前に終わると EPIPE が届く。受けないとメインのプロセスが例外で落ちる
  pipe?.on("error", () => {});
  pipe?.end(secret);
  child.unref();
  if (child.pid === undefined) {
    await exited;
    throw new Error("会議の録音のコマンドを起こせませんでした");
  }
  return { pid: child.pid, exited };
}

/** 始められなかった理由（<id>/recorder.json の error。書かれていなければ null） */
export async function recorderFailure(dir: string, id: string): Promise<string | null> {
  try {
    const state = JSON.parse(await readFile(path.join(dir, id, RECORDER_STATE_FILE), "utf8")) as { state?: unknown; error?: unknown };
    return state.state === "failed" && typeof state.error === "string" ? state.error : null;
  } catch {
    return null;
  }
}
