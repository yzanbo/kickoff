// DB クライアントのサービスの、HTTP で見られない中身: 接続を消したら、その接続のワーカーの接続（SQL のタブの途中のトランザクション）を閉じる
import assert from "node:assert/strict";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";
import type { BusEvent } from "@shared/foundation/contract";
import { inProcessWorker } from "@/features/database/testing/inProcessWorker";
import { databaseServiceOf, sqliteBody } from "./testing";
import { DbWorkerClient } from "./workerClient";

test("接続を消すと、その接続のワーカーの接続（SQL のタブの途中のトランザクションも）を閉じる。ほかの接続はそのまま", async () => {
  const core = setup({ features: ["database"] });
  const { store, project } = core;
  new DatabaseSync(path.join(project.repo_path, "app.db")).close();
  const databases = databaseServiceOf(core);
  const conn = store.dbConnections.create(project.id, sqliteBody({ name: "消す" }));
  const other = store.dbConnections.create(project.id, sqliteBody({ name: "ほか" }));
  const begin = (c: typeof conn) => databases.sql({ connection: c, project, workdir: null }, { session: "tab1", sql: "begin", write: false });
  await begin(conn);
  await begin(other);
  assert.equal(databases.inTransaction(conn, "tab1"), true);
  databases.removeConnection(conn.id);
  await until(() => !databases.inTransaction(conn, "tab1"));
  assert.equal(databases.inTransaction(other, "tab1"), true);
});

test("SQL のタブ: つなぐ先を用意している途中（パスワードを読む間など）に止めたら、文を流さない。次の文は流れる", async () => {
  const core = setup({ features: ["database"] });
  const { store, project } = core;
  const db = new DatabaseSync(path.join(project.repo_path, "app.db"));
  db.exec("create table t (a)");
  db.close();
  const databases = databaseServiceOf(core);
  const connection = store.dbConnections.create(project.id, sqliteBody());
  const sql = (text: string) => databases.sql({ connection, project, workdir: null }, { session: "tab1", sql: text, write: false });
  const insert = sql("insert into t values (1)");
  databases.cancel(connection, "tab1");
  await assert.rejects(insert, /止めました/);
  assert.deepEqual((await sql("select count(*) from t")).rows, [[0]]);
});

test("SQL のタブ: 文を止めて DB ワーカーごと止まったら、ほかのタブの消えた変更を知らせる（db_transactions_lost）。そのあとのコミットは失敗する", async () => {
  const core = setup({ features: ["database"] });
  const { store, project } = core;
  const db = new DatabaseSync(path.join(project.repo_path, "app.db"));
  db.exec("create table t (a)");
  db.close();
  const events: BusEvent[] = [];
  // 止める文だけ、ワーカーに届いたまま答えない（流している途中）
  let running = false;
  const client = new DbWorkerClient(() => {
    const worker = inProcessWorker();
    const send: typeof worker.send = (m) => ("params" in m && "sql" in m.params && m.params.sql === "select 1" ? void (running = true) : worker.send(m));
    return { ...worker, send };
  });
  const databases = databaseServiceOf(core, { client, publish: (e) => events.push(e) });
  const connection = store.dbConnections.create(project.id, sqliteBody());
  const sql = (session: string, text: string) => databases.sql({ connection, project, workdir: null }, { session, sql: text, write: false });
  await sql("変更中", "begin");
  await sql("変更中", "insert into t values (1)");
  const slow = sql("止める", "select 1");
  await until(() => running);
  databases.cancel(connection, "止める");
  await assert.rejects(slow, /止め/);
  assert.deepEqual(events.filter((e) => e.type === "db_transactions_lost"), [{ type: "db_transactions_lost", sessions: ["変更中"] }]);
  await assert.rejects(databases.commit(connection, "変更中"), /取り消されました/);
  assert.deepEqual((await sql("変更中", "select count(*) from t")).rows, [[0]]);
});

test("SQL のタブ: ［止める］をもう一度押したら、流れたままの文をもう一度止める", async () => {
  const core = setup({ features: ["database"] });
  const { store, project } = core;
  const cancelled: number[] = [];
  let sent = 0;
  // 文に答えず、止める頼みも効かないワーカー
  const client = new DbWorkerClient(() => ({ send: (m) => void ("cancel" in m ? cancelled.push(m.cancel) : (sent = m.id)), onMessage: () => {}, onExit: () => {}, kill: () => {} }));
  const databases = databaseServiceOf(core, { client });
  const connection = store.dbConnections.create(project.id, sqliteBody({ engine: "postgres", host: "127.0.0.1", file_path: null }));
  const slow = databases.sql({ connection, project, workdir: null }, { session: "tab1", sql: "select pg_sleep(20)", write: false });
  await until(() => sent > 0);
  databases.cancel(connection, "tab1");
  databases.cancel(connection, "tab1");
  assert.deepEqual(cancelled, [sent, sent]);
  client.stop();
  await assert.rejects(slow);
});
