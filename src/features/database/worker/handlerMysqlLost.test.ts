// DB ワーカーの MySQL: 失敗の答えのないまま接続が切れたとき。mysql2 は、答えを待つ文の形によって、接続か文の片方にしか知らせない
import assert from "node:assert/strict";
import { test } from "vitest";
import type { DbTarget, WorkerRequest } from "@shared/database/workerProtocol";
import { until } from "@/foundation/core/testing/until";
import { createWorkerHandler } from "./handler";
import { fakeMysql } from "./testing/fakeMysql";

const query = (id: number, target: DbTarget, sql: string): WorkerRequest => ({ id, method: "query", params: { session: "s", target, sql, max_rows: 10 } });

test("DB ワーカー（MySQL）: コミットの途中で切れたら、コミットできたかは分からないと伝え、次の文はつなぎ直して流す", async (t) => {
  const db = await fakeMysql();
  const handler = createWorkerHandler();
  t.onTestFinished(() => handler.closeAll());
  assert.equal((await handler.handle(query(1, db.target, "begin"))).ok, true);
  const commit = handler.handle({ id: 2, method: "commit", params: { session: "s" } });
  await until(() => db.statements.includes("COMMIT"));
  db.reset();
  const answer = await commit;
  assert.match(answer.ok ? "" : answer.error, /コミットできたかは分かりません/);
  assert.equal(!answer.ok && answer.in_transaction, false);
  assert.equal((await handler.handle(query(3, db.target, "begin"))).ok, true);
  db.reset();
});

test("DB ワーカー（MySQL）: 文の途中で切れたら、その文の失敗にする（返らないと、同じタブの次の文も流れない）", async (t) => {
  const db = await fakeMysql();
  const handler = createWorkerHandler();
  t.onTestFinished(() => handler.closeAll());
  await handler.handle(query(1, db.target, "begin"));
  const update = handler.handle(query(2, db.target, "update t set a = 1"));
  await until(() => db.statements.length === 2);
  db.reset();
  const answer = await update;
  assert.match(answer.ok ? "" : answer.error, /コミットしていない変更は残っていません/);
  assert.equal(!answer.ok && answer.in_transaction, false);
});
