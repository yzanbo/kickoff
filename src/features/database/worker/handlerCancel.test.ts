// DB ワーカーの［止める］: つないでいる途中に止める（PostgreSQL の偽物で時間を決める）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { DbTarget, WorkerRequest } from "@shared/database/workerProtocol";
import { until } from "@/foundation/core/testing/until";
import { createWorkerHandler } from "./handler";
import { fakePostgres } from "./testing/fakePostgres";

const query = (id: number, target: DbTarget, sql: string): WorkerRequest => ({ id, method: "query", params: { session: "s", target, sql, max_rows: 10 } });

test("DB ワーカー: DB につないでいる途中に止めたら、つながっても文を流さない", async (t) => {
  const db = await fakePostgres({ hold: true });
  const handler = createWorkerHandler();
  t.onTestFinished(() => handler.closeAll());
  const update = handler.handle(query(1, db.target, "update t set a = 1"));
  await until(() => db.waiting() === 1);
  await handler.cancel(1);
  db.release();
  const stopped = await Promise.race([update, until(() => db.statements.length > 0).then(() => null)]);
  assert.deepEqual(db.statements, []);
  assert.ok(stopped && !stopped.ok);
  assert.match(stopped.error, /止めました/);
});
