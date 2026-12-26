// DB を読むだけの別スレッド（readAside.ts が node:worker_threads で起こす。ビルドで out/main/readWorker.js）。大きな表を数えてもコアを止めない。
// 読むのは node: のものだけ（テストでは束ねずに .ts のまま動かすので、エイリアスの import を解決できない）
import { DatabaseSync } from "node:sqlite";
import { parentPort, workerData } from "node:worker_threads";

export interface ReadWorkerInput {
  file: string;
  sql: string;
}

export type ReadWorkerAnswer = { kind: "rows"; rows: unknown[] } | { kind: "failed"; message: string };

function run({ file, sql }: ReadWorkerInput): ReadWorkerAnswer {
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      // 行のオブジェクトはプロトタイプがなく、そのままでは渡せないことがあるので写す
      return { kind: "rows", rows: db.prepare(sql).all().map((row) => ({ ...row })) };
    } finally {
      db.close();
    }
  } catch (e) {
    return { kind: "failed", message: e instanceof Error ? e.message : String(e) };
  }
}

parentPort?.postMessage(run(workerData as ReadWorkerInput));
