// 録音のコマンドを起こして切り離す。新しいプロセスのまとまり（detached）で起こし、標準入出力はつながず（ログは録音のコマンドが <id>/recorder.log に書く）、
// 合言葉だけを標準入出力とは別のパイプ（fd 3）で 1 回渡し、メインは待たない（unref）。端末の Ctrl+C・メインの終了・コアが落ちたときの片付けで、
// 一緒に止まったり、閉じた出力に書いて落ちたりしないようにする（macOS には setsid のコマンドがないので Node の detached を使う）。
// 起こしたあとは、つないで録り始めたのを受けるまで待つ（startRecorder）
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Writable } from "node:stream";
import { errorMessage } from "@shared/foundation/errors";
import { canTalkToRecorder, RECORDER_SECRET_FILE, RECORDER_STATE_FILE, recorderArgs } from "@shared/meetingRecording/recorderProtocol";
import type { MeetingRecordingSource, MeetingRecordingSpawnRequest, MeetingRecordingSpawnResult } from "@shared/meetingRecording/types";
import type { Clock } from "@/foundation/core/clock";
import { signalProcess } from "@/foundation/desktop/app/processes";
import type { RecorderLink } from "./recorderLink";
import { spawnErrorText } from "./recorderModel";

/** version を聞いて答えを待つ上限（ms） */
const VERSION_TIMEOUT_MS = 10_000;
/** 起こしてから録り始めるまで待つ上限（初めての録音は、録り始める前にマイクの許可のダイアログを待つ） */
const SPAWN_WAIT_MS = 180_000;
/** 起こしたあと、ソケットができたかを見直す間 */
const SPAWN_POLL_MS = 200;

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

interface LaunchedRecorder {
  pid: number;
  /** 終わった（メインが動いている間だけ届く。切り離しているので、メインが終わっても録音のコマンドは続く） */
  exited: Promise<void>;
}

/** 録音のコマンドを起こす（形が合わない・起こせなければ投げる。録り始めたかは、つないで確かめる） */
async function launchRecorder(opts: { helper: string; dir: string; id: string; source: MeetingRecordingSource; watch: string[]; dev: boolean }): Promise<LaunchedRecorder> {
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
async function recorderFailure(dir: string, id: string): Promise<string | null> {
  try {
    const state = JSON.parse(await readFile(path.join(dir, id, RECORDER_STATE_FILE), "utf8")) as { state?: unknown; error?: unknown };
    return state.state === "failed" && typeof state.error === "string" ? state.error : null;
  } catch {
    return null;
  }
}

/**
 * 録音のコマンドを起こし、つないで録り始めたのを受けるまで待つ（録り始めたら pid、だめなら画面に出す文）。
 * launched は起こせたときに 1 回呼ぶ（どこに録っているかを覚えるため。起こせなければ呼ばない）
 */
export async function startRecorder(opts: {
  helper: string;
  dir: string;
  request: MeetingRecordingSpawnRequest;
  dev: boolean;
  link: Pick<RecorderLink, "connect" | "session">;
  clock: Clock;
  log(message: string): void;
  launched(): void;
}): Promise<MeetingRecordingSpawnResult> {
  const { request, link, clock } = opts;
  try {
    const launched = await launchRecorder({ helper: opts.helper, dir: opts.dir, id: request.id, source: request.source, watch: request.watch, dev: opts.dev });
    opts.launched();
    let exited = false;
    void launched.exited.then(() => (exited = true));
    const deadline = clock.now() + SPAWN_WAIT_MS;
    while (!exited && clock.now() < deadline) {
      if ((await link.connect()) && link.session()?.id === request.id) return { ok: true, pid: launched.pid };
      await clock.sleep(SPAWN_POLL_MS);
    }
    // 待ちきれなければ止める（ソケットを開く前なので、ふつうの SIGTERM で終わる）
    if (!exited) {
      signalProcess({ pid: launched.pid, group: false }, "SIGTERM");
      return { ok: false, error: "会議の録音のコマンドが応答しませんでした" };
    }
    const code = await recorderFailure(opts.dir, request.id);
    return { ok: false, error: code ? spawnErrorText(code) : "会議の録音のコマンドが始めてすぐに終わりました" };
  } catch (e) {
    opts.log(`会議の録音のコマンドを起こせません: ${errorMessage(e)}`);
    return { ok: false, error: errorMessage(e) };
  }
}
