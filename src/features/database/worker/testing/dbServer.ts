// 本物の DB サーバー（npm run test:db が Docker で立てる）に、ワーカーの中身を通して頼む補助
import { afterAll, beforeAll } from "vitest";
import type { DbObjectPath } from "@shared/database/types";
import type { DbTarget, WorkerMethod, WorkerMethods } from "@shared/database/workerProtocol";
import { createWorkerHandler } from "@/features/database/worker/handler";
import type { CASES } from "./driverCases";

type EngineCase = (typeof CASES)[number];

/** エンジンの DB のポート（0 = 立てていない。テストを飛ばす） */
export const dbServerPort = (c: EngineCase) => Number(process.env[`KICKOFF_DBTEST_${c.key}_PORT`] ?? 0);

/** describe の中で呼ぶ。始める前に DB がつながるまで待ち、終わったら接続を閉じる */
export function useDbServer(c: EngineCase) {
  const handler = createWorkerHandler();
  let last = 0;
  const newId = () => ++last;
  const target = (extra: Partial<DbTarget> = {}): DbTarget => ({
    engine: c.engine,
    host: "127.0.0.1",
    port: dbServerPort(c),
    database: c.database,
    username: c.user,
    password: process.env.KICKOFF_DBTEST_PASSWORD ?? "",
    file: null,
    ssl: null,
    read_only: false,
    ...extra,
  });
  const path: DbObjectPath = c.engine === "postgres" ? { database: c.database, schema: "public" } : { database: c.database, schema: null };
  const call = async <M extends WorkerMethod>(method: M, params: WorkerMethods[M]["params"], id = newId()): Promise<WorkerMethods[M]["result"]> => {
    const res = await handler.handle({ id, method, params });
    if (!res.ok) throw new Error(res.error);
    return res.result as WorkerMethods[M]["result"];
  };
  const sql = (text: string, session = "main", extra: Partial<DbTarget> = {}) => call("query", { session, target: target(extra), sql: text, max_rows: 1000 });

  beforeAll(async () => {
    // ポートが開いても初期化の途中のことがあるので、つながるまで待つ
    const end = Date.now() + 120_000;
    for (;;) {
      try {
        await call("test", { target: target() });
        return;
      } catch (e) {
        if (Date.now() > end) throw e;
        await new Promise((r) => setTimeout(r, 1000)); // test-rules-ignore: 本物の DB サーバーが起きるまでの問い直しの間隔（db の組だけ・Docker の中）
      }
    }
  });
  afterAll(() => handler.closeAll());
  return { handler, call, sql, target, path, newId };
}
