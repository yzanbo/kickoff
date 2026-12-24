// 文の失敗のあとの、トランザクションの様子。失敗と一緒にトランザクションが終わる（接続が切れた・MySQL のデッドロック・SQLite の OR ROLLBACK など）と、
// 次の文はトランザクションの外で流れて、その文だけがコミットされる。失敗の文に添え、コアにも終わったことを返して「コミットしていない」の印を外す
import { errorMessage } from "@shared/foundation/errors";
import type { DbDriver } from "./driver";

/** トランザクションが終わっていたときに添える文（コミットしたあとに切れたこともあるので、「取り消した」とは言わない） */
export const CHANGES_GONE = "トランザクションは終わりました。コミットしていない変更は残っていません";

/** コミットの途中で接続が切れたときの文（DB に届いて済んだのか、分からない） */
export const COMMIT_UNKNOWN = "コミットの途中で DB との接続が切れたので、コミットできたかは分かりません。DB の中身を確かめてください";

/** 接続を使う頼みの失敗（inTransaction: 失敗したあとも、トランザクションの途中か） */
export class SessionError extends Error {
  constructor(
    message: string,
    readonly inTransaction: boolean,
  ) {
    super(message);
  }
}

/** コミットする。変更が残ったか分からない終わり方を、済んだように見せない（もう終わっていた・途中で接続が切れた） */
export async function commitTransaction(driver: DbDriver): Promise<void> {
  if (!driver.inTransaction()) throw new SessionError("トランザクションはもう終わっていたので、コミットできません。コミットしていない変更は残っていません", false);
  await watchTransaction(driver, () =>
    driver.commit().catch((e: unknown) => {
      throw driver.alive() ? e : new Error(COMMIT_UNKNOWN);
    }),
  );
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
