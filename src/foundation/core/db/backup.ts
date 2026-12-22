// DB の控え: <保存先>/db-backups/kickoff-<database_id の頭 8 文字>-<UTC の日時>.db に、同じ database_id の分だけを新しいほうから BACKUP_KEEP 個残す。
// 写して調べるのは別スレッド（backupWorker.ts）。よい写しだと分かってから名前を付け、そのあとで古い控えを消す
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";
import { errorMessage } from "@shared/foundation/errors";
import { timed } from "@/foundation/core/system/stallWatch";
import type { BackupWorkerAnswer, BackupWorkerInput } from "./backupWorker";
import { errcodeOf, isDamageCode, judgeCheck, rebuildIndexes, searchTables } from "./damage";
import { DB_BACKUPS_FOLDER } from "./db";

/** 残す控えの数 */
const BACKUP_KEEP = 3;
/** 写す前に、DB の大きさの何倍の空きを求めるか */
const FREE_RATIO = 1.2;
/** 書きかけの写し */
const WRITING = ".tmp";

export interface BackupFile {
  file: string;
  /** 取った時刻（ms。名前から読む。ファイルの更新時刻は、写したり戻したりすると変わる） */
  at: number;
}

/** taken = 控えにした / damaged = DB が壊れている（控えにせず、前の控えも消さない）/ failed = 取れなかった（空き不足など。壊れてはいない） */
export type BackupResult = { kind: "taken"; file: string } | { kind: "damaged"; detail: string } | { kind: "failed"; message: string };

const NAME = /^kickoff-([0-9a-f]{8})-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.db$/;

const backupName = (databaseId: string, at: number) => `kickoff-${databaseId.slice(0, 8)}-${new Date(at).toISOString().replace(/[-:]|\.\d+/g, "")}.db`;

/** 控えの名前から、取った時刻（ms。控えの名前でなければ null） */
export function backupTimeOf(name: string): number | null {
  const m = NAME.exec(name);
  if (!m) return null;
  const [year = 0, month = 1, ...rest] = m.slice(2).map(Number);
  return Date.UTC(year, month - 1, ...(rest as [number, number, number, number]));
}

/** 全部の控え（新しい順）。いまより先の日時のもの（時計が狂っていたときの控え）は、いつのものか分からないので、いちばん古いとみなして後ろに置く */
export function listAllBackups(dataDir: string, now: number): BackupFile[] {
  const dir = path.join(dataDir, DB_BACKUPS_FOLDER);
  return (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
    .flatMap((name): BackupFile[] => {
      const at = backupTimeOf(name);
      return at === null ? [] : [{ file: path.join(dir, name), at }];
    })
    .sort((a, b) => Number(a.at > now) - Number(b.at > now) || b.at - a.at);
}

/** その database_id の控え（新しい順） */
export const listBackups = (dataDir: string, databaseId: string, now: number): BackupFile[] =>
  listAllBackups(dataDir, now).filter((b) => path.basename(b.file).startsWith(`kickoff-${databaseId.slice(0, 8)}-`));

/** 最後に控えを取った時刻（なければ null。いまより先の日時は数えない） */
export const lastBackupAt = (dataDir: string, databaseId: string, now: number): number | null => listBackups(dataDir, databaseId, now).find((b) => b.at <= now)?.at ?? null;

export interface BackupJob {
  dataDir: string;
  /** DB のファイル */
  file: string;
  /** コアが開いている接続（索引の作り直しに使う） */
  db: DatabaseSync;
  databaseId: string;
  now: number;
  /** backupWorker のファイル */
  workerFile: string;
  /** 止めたら、別スレッドを終える */
  signal: AbortSignal;
}

/** 控えを 1 つ取る。作り直せば直る索引だけが壊れていれば、作り直してもう 1 回だけ取る */
export async function takeBackup(job: BackupJob): Promise<BackupResult> {
  try {
    const dir = path.join(job.dataDir, DB_BACKUPS_FOLDER);
    fs.mkdirSync(dir, { recursive: true });
    // 前に途中で終わった書きかけを消す（書きかけは、どの DB の分でも控えではない）
    for (const name of fs.readdirSync(dir)) if (name.endsWith(WRITING)) fs.rmSync(path.join(dir, name), { force: true });
    const short = await shortOfSpace(job.file, dir);
    if (short) return { kind: "failed", message: short };
    const file = path.join(dir, backupName(job.databaseId, job.now));
    return (await copyAndCheck(job, file, true)) ?? (await copyAndCheck(job, file, false)) ?? { kind: "failed", message: "控えを取り直せませんでした" };
  } catch (e) {
    return { kind: "failed", message: errorMessage(e) };
  }
}

/** 写して調べ、よければ控えにする（索引を作り直したので取り直すなら null） */
async function copyAndCheck(job: BackupJob, file: string, mayRepair: boolean): Promise<BackupResult | null> {
  const writing = `${file}${WRITING}`;
  const answer = await runWorker(job.workerFile, { file: job.file, copyTo: writing }, job.signal);
  if (answer.kind === "failed") {
    fs.rmSync(writing, { force: true });
    return isDamageCode(answer.errcode) ? { kind: "damaged", detail: answer.message } : { kind: "failed", message: answer.message };
  }
  const verdict = judgeCheck(answer.lines, searchTables(job.db));
  if (verdict.kind === "ok") {
    fs.renameSync(writing, file);
    // 新しい控えが置けてから消す（よい控えを、悪い写しで押し出さない）
    for (const old of listBackups(job.dataDir, job.databaseId, job.now).slice(BACKUP_KEEP)) fs.rmSync(old.file, { force: true });
    return { kind: "taken", file };
  }
  fs.rmSync(writing, { force: true });
  const damaged: BackupResult = { kind: "damaged", detail: answer.lines.slice(0, 5).join(" / ") };
  if (verdict.kind === "damaged" || !mayRepair) return damaged;
  try {
    timed("db:rebuildIndexes", rebuildIndexes)(job.db, verdict);
    return null;
  } catch (e) {
    return isDamageCode(errcodeOf(e)) ? damaged : { kind: "failed", message: errorMessage(e) };
  }
}

/** 空きが足りなければ、その文（写している途中でディスクを埋めない） */
async function shortOfSpace(file: string, dir: string): Promise<string | null> {
  // kickoff.db は stat だけで調べる（同じプロセスで開いて閉じると、SQLite のロックが外れることがある）
  const need = fs.statSync(file).size * FREE_RATIO;
  const { bavail, bsize } = await fs.promises.statfs(dir);
  return bavail * bsize < need ? "ディスクの空きが足りません" : null;
}

/** 別スレッドで写して調べる・調べる（答えは、接続を閉じ終えてから返す） */
function runWorker(workerFile: string, input: BackupWorkerInput, signal: AbortSignal | null = null): Promise<BackupWorkerAnswer> {
  if (signal?.aborted) return Promise.resolve({ kind: "failed", errcode: null, message: "止めました" });
  return new Promise((resolve) => {
    let answer: BackupWorkerAnswer = { kind: "failed", errcode: null, message: "控えを調べる処理が、途中で終わりました" };
    const worker = new Worker(workerFile, { workerData: input });
    const stop = () => void worker.terminate();
    signal?.addEventListener("abort", stop, { once: true });
    worker.once("message", (m: BackupWorkerAnswer) => (answer = m));
    worker.once("error", (e) => (answer = { kind: "failed", errcode: null, message: errorMessage(e) }));
    // 接続を閉じ終えてから次へ進む（答えは exit より先に届く）
    worker.once("exit", () => {
      signal?.removeEventListener("abort", stop);
      resolve(answer);
    });
  });
}

/** 控えの全部のページを別スレッドで調べる（壊れていない = true） */
export async function pagesIntact(file: string, workerFile: string): Promise<boolean> {
  const answer = await runWorker(workerFile, { file, copyTo: null });
  return answer.kind === "checked" && answer.lines[0] === "ok";
}
