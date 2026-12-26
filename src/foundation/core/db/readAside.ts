// 重い読み取り（大きな表の集計）を、読み取り専用の別の接続で、別スレッドから流す
import type { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";
import type { ReadWorkerAnswer, ReadWorkerInput } from "./readWorker";

export type AsideReader = <Row>(sql: string, signal: AbortSignal) => Promise<Row[]>;

/** workerFile（readWorker のファイル）がない・メモリの DB（テスト）なら、同じ接続で読む */
export function createAsideReader(db: Pick<DatabaseSync, "prepare" | "location">, workerFile: string | null): AsideReader {
  const file = db.location();
  return async <Row>(sql: string, signal: AbortSignal) => {
    if (file === null || workerFile === null) return db.prepare(sql).all() as Row[];
    const answer = await ask(workerFile, { file, sql }, signal);
    if (answer.kind === "failed") throw new Error(answer.message);
    return answer.rows as Row[];
  };
}

function ask(workerFile: string, input: ReadWorkerInput, signal: AbortSignal): Promise<ReadWorkerAnswer> {
  signal.throwIfAborted();
  return new Promise((resolve) => {
    let answer: ReadWorkerAnswer = { kind: "failed", message: "データベースを読む処理が、途中で終わりました" };
    const worker = new Worker(workerFile, { workerData: input });
    const stop = () => void worker.terminate();
    signal.addEventListener("abort", stop, { once: true });
    worker.once("message", (m: ReadWorkerAnswer) => (answer = m));
    worker.once("error", (e) => (answer = { kind: "failed", message: String(e) }));
    // 接続を閉じ終えてから返す（答えは exit より先に届く。DB を閉じる側が、読み終わりを待てるように）
    worker.once("exit", () => {
      signal.removeEventListener("abort", stop);
      resolve(answer);
    });
  });
}
