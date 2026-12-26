// 製品版・開発版の Kickoff の様子（npm run install-app・npm run publish が使う）: どの Kickoff のターミナルから流したか・プロセスが動いているか・
// 実行中のチャットの数（/api/status の agents.running。子チャットも入る）・会議の録音中か（/api/status の meeting_recording）・まとめて消している途中の数（work_before_quit）。
// 金庫を開ける前と製品版を終了する前に、AI が動いていないこと・製品版が録音中でも消している途中でもないことを確かめる
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** 確かめる Kickoff（保存先とポートは src/foundation/core/system/appEnv.ts と同じ） */
export const KICKOFF_APPS = [
  { label: "製品版", dir: path.join(os.homedir(), "Library", "Application Support", "Kickoff"), port: 4317 },
  { label: "開発版", dir: path.join(os.homedir(), "Library", "Application Support", "Kickoff Dev"), port: 4318 },
];

/**
 * どの Kickoff の内蔵ターミナルから流したか（KICKOFF_TERMINAL_OF。印のない古い版の Kickoff は TERM_PROGRAM だけなので unknown）。
 * Kickoff の外（macOS のターミナルなど）は null
 */
export function kickoffTerminalOf(env = process.env) {
  if (env.KICKOFF_TERMINAL_OF === "production" || env.KICKOFF_TERMINAL_OF === "development") return env.KICKOFF_TERMINAL_OF;
  if (env.KICKOFF_TERMINAL_OF || env.TERM_PROGRAM === "Kickoff") return "unknown";
  return null;
}

/** コマンドラインがその文字を含むプロセスがあるか（pgrep -f） */
export function processRunning(pattern) {
  try {
    execFileSync("pgrep", ["-f", pattern], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** 動いていない（つながらない・token がない）ときの印 */
const DOWN = Symbol("down");

/** その Kickoff の /api/status の答え（動いていなければ DOWN、動いているのに読めなければ null） */
async function statusOf(app) {
  let token;
  try {
    token = readFileSync(path.join(app.dir, "token"), "utf8").trim();
  } catch {
    return DOWN;
  }
  let res;
  try {
    res = await fetch(`http://127.0.0.1:${app.port}/api/status`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) });
  } catch {
    return DOWN;
  }
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * その Kickoff で実行中のチャットの数。動いていない（つながらない・token がない）ときは 0。
 * 動いているのに答えが読めないときは、数えられないので null
 */
export async function runningChatsOf(app) {
  const status = await statusOf(app);
  if (status === DOWN) return 0;
  const running = status?.agents?.running;
  return Number.isInteger(running) ? running : null;
}

/**
 * その Kickoff が会議の録音中か。動いていない・答えが読めない・欄がない（録音のない前の版）ときは false
 * （読めない答えは、同じ所で確かめる実行中のチャットの数が止める）
 */
export async function meetingRecordingOf(app) {
  const status = await statusOf(app);
  return status !== DOWN && status?.meeting_recording === true;
}

/** その Kickoff でまとめて消している途中の数（終える前に済むまで待つ仕事）。動いていない・答えが読めない・欄がない（ストレージのない前の版）ときは 0 */
export async function workBeforeQuitOf(app) {
  const status = await statusOf(app);
  const count = status === DOWN ? 0 : status?.work_before_quit;
  return Number.isInteger(count) ? count : 0;
}

/** 実行中のチャットがあれば止める理由の文（なければ null） */
export function busyMessage(results) {
  const busy = results.filter((r) => r.running !== 0);
  if (busy.length === 0) return null;
  const parts = busy.map((r) => (r.running === null ? `${r.label}（数えられません）` : `${r.label}（${r.running} 件）`));
  return `実行中のチャットがあります: ${parts.join("・")}。終わってからもう一度実行してください`;
}

/** 会議の録音中で止める理由の文（録音中でなければ null） */
export const meetingRecordingMessage = (recording) =>
  recording ? "会議の録音中です。Kickoff のメニューバー（Kickoff がいなければ会議の録音の項目）で停止してから実行してください" : null;

/**
 * 製品版が会議の録音中でないことを確かめる（録音中なら終了コード 1 で止める。入れ替えると動いている録音のコマンドの下でアプリが替わるため）。
 * 開発版の録音では止めない（製品版を入れ替えても開発版の録音は続く）。いまはコアに聞くだけで、Kickoff が止まっている間の録音のコマンドには聞かない
 */
export async function assertNoMeetingRecording(app = KICKOFF_APPS[0]) {
  const message = meetingRecordingMessage(await meetingRecordingOf(app));
  if (message) {
    console.error(message);
    process.exit(1);
  }
}

/** まとめて消している途中で止める理由の文（なければ null） */
export const workBeforeQuitMessage = (count) => (count > 0 ? `ストレージで選んだものを消しています（残り ${count} 件）。終わってからもう一度実行してください` : null);

/**
 * 製品版がストレージで消している途中でないことを確かめる（途中なら終了コード 1 で止める。終了を頼むと、全部消し終えるまで終わらず、
 * 待つ上限を過ぎて入れ替えが途中で止まるため）
 */
export async function assertNoWorkBeforeQuit(app = KICKOFF_APPS[0]) {
  const message = workBeforeQuitMessage(await workBeforeQuitOf(app));
  if (message) {
    console.error(message);
    process.exit(1);
  }
}

/** 製品版と開発版に実行中のチャットがないことを確かめる（あれば終了コード 1 で止める） */
export async function assertNoRunningChats(apps = KICKOFF_APPS) {
  const results = await Promise.all(apps.map(async (app) => ({ label: app.label, running: await runningChatsOf(app) })));
  const message = busyMessage(results);
  if (message) {
    console.error(message);
    process.exit(1);
  }
}
