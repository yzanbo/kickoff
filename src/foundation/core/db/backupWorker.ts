// DB の控えを取る別スレッド（backup.ts が node:worker_threads で起こす。ビルドで out/main/backupWorker.js）。DB が大きくてもコアを止めない。
// 読むのは node: のものだけ（テストでは束ねずに .ts のまま動かすので、エイリアスの import を解決できない）
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { parentPort, workerData } from "node:worker_threads";

export interface BackupWorkerInput {
  /** 写す DB */
  file: string;
  /** 写しを書くファイル（まだないこと） */
  out: string;
}

/** copied = 写せた（lines は写しに流した quick_check の答え）/ failed = 写せなかった（errcode は SQLite の失敗でなければ null） */
export type BackupWorkerAnswer = { kind: "copied"; lines: string[] } | { kind: "failed"; errcode: number | null; message: string };

/** 調べの答えはこの行まで読む（壊れていれば何行でも出る） */
const MAX_LINES = 100;

function copy({ file, out }: BackupWorkerInput): void {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec(`VACUUM INTO '${out.replaceAll("'", "''")}'`);
  } finally {
    db.close();
  }
}

function check(out: string): string[] {
  const db = new DatabaseSync(out, { readOnly: true });
  try {
    return (db.prepare(`PRAGMA quick_check(${MAX_LINES})`).all() as { quick_check: string }[]).map((r) => r.quick_check);
  } finally {
    db.close();
  }
}

/** 名前を変える前に中身をディスクへ書き切る（電源が落ちたとき、名前だけがよい控えにならないように） */
function flush(out: string): void {
  const fd = fs.openSync(out, "r+");
  try {
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function run(input: BackupWorkerInput): BackupWorkerAnswer {
  try {
    copy(input);
    const lines = check(input.out);
    flush(input.out);
    return { kind: "copied", lines };
  } catch (e) {
    const errcode = e instanceof Error && "errcode" in e && typeof e.errcode === "number" ? e.errcode : null;
    return { kind: "failed", errcode, message: e instanceof Error ? e.message : String(e) };
  }
}

parentPort?.postMessage(run(workerData as BackupWorkerInput));
