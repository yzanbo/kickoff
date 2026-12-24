// DB ワーカーの［止める］: つないでいる途中に止める・止めるための接続に失敗する（PostgreSQL の偽物で時間を決める）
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

test("DB ワーカー: 止めるための接続に失敗しても落ちず、もう一度止められる。止めている途中に重ねて頼んでも、頼みは 1 つ", async (t) => {
  const db = await fakePostgres();
  const handler = createWorkerHandler();
  t.onTestFinished(() => handler.closeAll());
  const slow = handler.handle(query(1, db.target, "select pg_sleep(20)"));
  await until(() => db.statements.length === 1);
  db.refuse();
  // main.ts は答えを待たずに呼ぶので、ここで投げるとワーカーごと落ち、ほかのタブの変更も消える
  await handler.cancel(1);
  await db.accept();
  const again = handler.cancel(1);
  await until(() => db.statements.length === 2);
  await handler.cancel(1);
  assert.deepEqual(db.statements, ["select pg_sleep(20)", "SELECT pg_cancel_backend($1)"]);
  // 止める接続が途中で切れても落ちない
  db.hangUp();
  await again;
  assert.equal((await slow).ok, false);
});

test("DB ワーカー: 止める頼みが DB に届き終わるまで、同じ接続の次の文を流さない（遅れて届くと、次の文が止まる）", async (t) => {
  const db = await fakePostgres({ hold: true });
  const handler = createWorkerHandler();
  t.onTestFinished(() => handler.closeAll());
  const first = handler.handle(query(1, db.target, "select 1"));
  await until(() => db.waiting() === 1);
  db.release();
  await until(() => db.statements.length === 1);
  const cancel = handler.cancel(1);
  await until(() => db.waiting() === 1);
  // 止める接続を待つ間に、いまの文は終わった
  db.finish();
  await first;
  const second = handler.handle(query(2, db.target, "update t set a = 1"));
  db.release();
  await until(() => db.statements.length === 2);
  assert.equal(db.statements[1], "SELECT pg_cancel_backend($1)");
  db.finish();
  await cancel;
  await until(() => db.statements.length === 3);
  assert.equal(db.statements[2], "update t set a = 1");
  db.hangUp();
  assert.equal((await second).ok, false);
});

test("DB ワーカー: DB との接続が切れたら、コミットは失敗にし（変更は消えている）、取り消しは済んだことにする", async (t) => {
  const db = await fakePostgres({ status: "T" });
  const handler = createWorkerHandler();
  t.onTestFinished(() => handler.closeAll());
  const finish = (id: number, method: "commit" | "rollback") => handler.handle({ id, method, params: { session: "s" } });
  const lose = async (id: number) => {
    const running = handler.handle(query(id, db.target, "select 1"));
    await until(() => db.statements.length === id);
    db.hangUp();
    await running;
  };
  await lose(1);
  const commit = await finish(10, "commit");
  assert.ok(!commit.ok);
  assert.match(commit.error, /コミットしていない変更は、取り消されました/);
  await lose(2);
  assert.deepEqual(await finish(11, "rollback"), { id: 11, ok: true, result: { in_transaction: false } });
});

test("DB ワーカー: 止める頼みが DB に届き終わるまで、コミットも流さない（遅れて届くと、コミットが止まる）", async (t) => {
  const db = await fakePostgres({ hold: true, status: "T" });
  const handler = createWorkerHandler();
  t.onTestFinished(() => handler.closeAll());
  const update = handler.handle(query(1, db.target, "update t set a = 1"));
  await until(() => db.waiting() === 1);
  db.release();
  await until(() => db.statements.length === 1);
  const cancel = handler.cancel(1);
  await until(() => db.waiting() === 1);
  db.finish();
  await update;
  const commit = handler.handle({ id: 2, method: "commit", params: { session: "s" } });
  db.release();
  await until(() => db.statements.length === 2);
  assert.equal(db.statements[1], "SELECT pg_cancel_backend($1)");
  db.finish();
  await cancel;
  await until(() => db.statements.length === 3);
  assert.equal(db.statements[2], "COMMIT");
  db.hangUp();
  assert.equal((await commit).ok, false);
});
