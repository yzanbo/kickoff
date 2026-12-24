// DB ワーカーの［止める］: つないでいる途中に止める・止めるための接続に失敗する（PostgreSQL の偽物で時間を決める）
import assert from "node:assert/strict";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { MessageChannel } from "node:worker_threads";
import { test } from "vitest";
import type { DbTarget, PingEvent, WorkerPong, WorkerRequest, WorkerResponse } from "@shared/database/workerProtocol";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { until } from "@/foundation/core/testing/until";
import { createCatchUp } from "./catchUp";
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

test("DB ワーカー: DB につないでいる途中に閉じたら（接続を切る・タブを閉じる）、つながっても文を流さず、接続も残さない。待っていた文も流さない", async (t) => {
  for (const how of ["close", "closeMatching"] as const) {
    const db = await fakePostgres({ hold: true });
    const opened: string[] = [];
    const handler = createWorkerHandler((e) => e.event === "session" && opened.push(`${e.name}:${e.open}`));
    t.onTestFinished(() => handler.closeAll());
    const update = handler.handle(query(1, db.target, "update t set a = 1"));
    const next = handler.handle(query(2, db.target, "update t set a = 2"));
    await until(() => db.waiting() === 1);
    await handler.handle(how === "close" ? { id: 3, method: how, params: { session: "s" } } : { id: 3, method: how, params: { prefixes: ["s"] } });
    db.release();
    const answers = await Promise.race([Promise.all([update, next]), until(() => db.statements.length > 0 || db.waiting() > 0).then(() => null)]);
    assert.ok(answers, `${how}: 閉じたあとに流れた`);
    for (const a of answers) assert.match(a.ok ? "" : a.error, /接続を切ったので/);
    assert.deepEqual([db.statements, opened], [[], []]);
    // 閉じたあとに頼んだ文は、つなぎ直して流れる
    const again = handler.handle(query(4, db.target, "select 1"));
    await until(() => db.waiting() === 1);
    db.release();
    await until(() => db.statements.length === 1);
    db.finish();
    await again;
  }
});

test("DB ワーカー: 接続を切るときは、止める頼みが DB に届き終わってから閉じる（先に閉じるとトンネルも消え、文が DB で最後まで流れる）", async (t) => {
  const db = await fakePostgres();
  const handler = createWorkerHandler();
  t.onTestFinished(() => handler.closeAll());
  const update = handler.handle(query(1, db.target, "update t set a = 1"));
  await until(() => db.statements.length === 1);
  const cancel = handler.cancel(1);
  const close = handler.handle({ id: 2, method: "close", params: { session: "s" } });
  await until(() => db.statements.length === 2);
  assert.equal(db.connections(), 2);
  // 流している文と、止める頼みの両方に答える
  db.finish();
  db.finish();
  await cancel;
  assert.equal((await close).ok, true);
  assert.equal((await update).ok, false);
});

test("DB ワーカー: 行の保存の、文と文の間に止めたら、残りの文もコミットも流さずに取り消す（止める頼みは、流している文にしか効かない）", async (t) => {
  const db = await fakePostgres();
  const handler = createWorkerHandler();
  t.onTestFinished(() => handler.closeAll());
  const insert = { sql: "insert into t values (1)", params: [], expect: null };
  const apply = handler.handle({ id: 1, method: "apply", params: { session: "s", target: db.target, statements: [insert, insert] } });
  await until(() => db.statements.length === 1);
  db.complete("BEGIN");
  await until(() => db.statements.length === 2);
  const cancel = handler.cancel(1);
  await until(() => db.statements.length === 3);
  // 止める頼みが届く前に、1 件目が済んだ
  db.complete("INSERT 0 1");
  await until(() => db.statements.length === 4);
  assert.deepEqual(db.statements, ["BEGIN", insert.sql, "SELECT pg_cancel_backend($1)", "ROLLBACK"]);
  db.complete("SELECT 1");
  db.complete("ROLLBACK");
  await cancel;
  const answer = await apply;
  assert.ok(!answer.ok);
  assert.match(answer.error, /止めました。すべて取り消しました/);
});

/** 空の表 t のある SQLite のファイルと、入っている行の数 */
function sqliteFile(onTestFinished: (fn: () => void) => void) {
  const file = path.join(tempDir(), "t.db");
  const db = new DatabaseSync(file);
  onTestFinished(() => db.close());
  db.exec("CREATE TABLE t (a INTEGER)");
  const target: DbTarget = { engine: "sqlite", host: null, port: null, database: null, username: null, password: null, file, ssl: null, read_only: false };
  return { target, rows: () => db.prepare("SELECT count(*) AS n FROM t").get()?.n };
}

test("DB ワーカー（SQLite）: 書き込みと「閉じる」が続けて届いたら、書き込みを流さない（ほかのタブの長い文を待つ間に、両方がたまる）", async (t) => {
  const { target, rows } = sqliteFile(t.onTestFinished);
  // コアとのつなぎと同じ MessagePort で届ける（1 通ずつ別の回で届くので、書き込みを先に受ける）
  const { port1: core, port2: worker } = new MessageChannel();
  t.onTestFinished(() => core.close());
  const catchUp = createCatchUp((event) => worker.postMessage(event));
  const handler = createWorkerHandler(() => {}, { catchUp: catchUp.wait });
  t.onTestFinished(() => handler.closeAll());
  worker.on("message", (m: WorkerRequest | WorkerPong) => {
    if ("pong" in m) catchUp.receive(m.pong);
    else void handler.handle(m).then((answer) => worker.postMessage(answer));
  });
  const answers = new Map<number, WorkerResponse>();
  core.on("message", (m: WorkerResponse | PingEvent) => {
    if ("event" in m) core.postMessage({ pong: m.id });
    else answers.set(m.id, m);
  });
  core.postMessage(query(1, target, "select 1"));
  await until(() => answers.has(1));
  core.postMessage(query(2, target, "insert into t values (1)"));
  core.postMessage({ id: 3, method: "close", params: { session: "s" } });
  await until(() => answers.size === 3);
  const insert = answers.get(2);
  assert.ok(insert && !insert.ok);
  assert.match(insert.error, /接続を切ったので、流しませんでした/);
  assert.equal(rows(), 0);
});

test("DB ワーカー（SQLite）: 先に届いた頼みを受けきるのを待つ間は、ほかのタブの文も始めない（始めると、その間に送られた「閉じる」を受けられない）", async (t) => {
  const { target, rows } = sqliteFile(t.onTestFinished);
  const waits: (() => void)[] = [];
  const handler = createWorkerHandler(() => {}, { catchUp: () => new Promise((resolve) => void waits.push(resolve)) });
  t.onTestFinished(() => handler.closeAll());
  const first = handler.handle(query(1, target, "insert into t values (1)"));
  await until(() => waits.length === 1);
  const other = handler.handle({ id: 2, method: "query", params: { session: "other", target, sql: "insert into t values (2)", max_rows: 10 } });
  await handler.handle({ id: 3, method: "close", params: { session: "s" } });
  assert.equal(waits.length, 1);
  waits[0]?.();
  assert.equal((await first).ok, false);
  await until(() => waits.length === 2);
  assert.equal(rows(), 0);
  waits[1]?.();
  assert.equal((await other).ok, true);
  assert.equal(rows(), 1);
});
