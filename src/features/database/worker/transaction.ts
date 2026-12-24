// 文の失敗のあとの、トランザクションの様子。失敗と一緒にトランザクションが終わる（接続が切れた・MySQL のデッドロック・SQLite の OR ROLLBACK など）と、
// 次の文はトランザクションの外で流れて、その文だけがコミットされる。失敗の文に添え、コアにも終わったことを返して「コミットしていない」の印を外す
import { errorMessage } from "@shared/foundation/errors";
import type { DbDriver } from "./driver";

/** トランザクションが終わっていたときに添える文（コミットしたあとに切れたこともあるので、「取り消した」とは言わない） */
export const CHANGES_GONE = "トランザクションは終わりました。コミットしていない変更は残っていません";

/** 接続を使う頼みの失敗（inTransaction: 失敗したあとも、トランザクションの途中か） */
export class SessionError extends Error {
  constructor(
    message: string,
    readonly inTransaction: boolean,
  ) {
    super(message);
  }
}

/** 流して、失敗したら、トランザクションの様子を添えた失敗（SessionError）にする */
export async function watchTransaction<T>(driver: DbDriver, fn: () => Promise<T>): Promise<T> {
  const before = driver.inTransaction();
  try {
    return await fn();
  } catch (e) {
    if (driver.alive()) await driver.syncTransaction().catch(() => {});
    const after = driver.alive() && driver.inTransaction();
    throw new SessionError(before && !after ? `${errorMessage(e)}\n${CHANGES_GONE}` : errorMessage(e), after);
  }
}
