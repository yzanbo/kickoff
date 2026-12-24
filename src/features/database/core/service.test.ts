// DB クライアントのサービスの、HTTP で見られない中身: 接続を消したら、その接続のワーカーの接続（SQL のタブの途中のトランザクション）を閉じる
import assert from "node:assert/strict";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";
import type { BusEvent } from "@shared/foundation/contract";
import { inProcessWorker } from "@/features/database/testing/inProcessWorker";
import { databaseServiceOf, sqliteBody } from "./testing";
import type { WorkerMessage, WorkerMethods, WorkerRequest } from "@shared/database/workerProtocol";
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
  const client = new DbWorkerClient(() => ({ send: (m) => void ("cancel" in m ? cancelled.push(m.cancel) : "id" in m && (sent = m.id)), onMessage: () => {}, onExit: () => {}, kill: () => {} }));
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

test("SQL のタブ: 切る・閉じる・消すと、つなぐ先を用意している途中の文は送らず、流している文は止める。SQLite に送った文は止めない（ワーカーごと止まり、ほかの変更も消える）", async () => {
  const core = setup({ features: ["database"] });
  const { store, project } = core;
  const seen: string[] = [];
  const client = new DbWorkerClient(() => ({ send: (m) => void seen.push("method" in m ? m.method : "止める"), onMessage: () => {}, onExit: () => {}, kill: () => void seen.push("ワーカーを止める") }));
  const databases = databaseServiceOf(core, { client });
  const server = () => store.dbConnections.create(project.id, sqliteBody({ engine: "postgres", host: "127.0.0.1", file_path: null }));
  type Connection = ReturnType<typeof server>;
  const ways: ((c: Connection) => unknown)[] = [(c) => databases.closeSession(c, "tab1"), (c) => databases.disconnect(c, false), (c) => databases.removeConnection(c.id)];
  const update = (connection: Connection) => databases.sql({ connection, project, workdir: null }, { session: "tab1", sql: "update t set a = 1", write: false }).catch((e: Error) => e.message);
  for (const close of ways) {
    const early = server();
    const waiting = update(early);
    void Promise.resolve(close(early)).catch(() => {});
    assert.equal(await waiting, "止めました");
    assert.ok(!seen.includes("query"));
    const late = server();
    void update(late);
    await until(() => seen.includes("query"));
    void Promise.resolve(close(late)).catch(() => {});
    assert.ok(seen.includes("止める"));
    seen.length = 0;
  }
  new DatabaseSync(path.join(project.repo_path, "app.db")).close();
  const file = store.dbConnections.create(project.id, sqliteBody());
  void update(file);
  await until(() => seen.includes("query"));
  void databases.closeSession(file, "tab1").catch(() => {});
  assert.deepEqual(seen, ["query", "close"]);
  client.stop();
});

test("行の保存: 接続を切る・消すと、つなぐ先を用意している途中の保存は送らず、流している保存は止める", async () => {
  const core = setup({ features: ["database"] });
  const { store, project } = core;
  const seen: string[] = [];
  const client = new DbWorkerClient(() => ({ send: (m) => void seen.push("method" in m ? m.method : "止める"), onMessage: () => {}, onExit: () => {}, kill: () => {} }));
  const databases = databaseServiceOf(core, { client });
  const server = () => store.dbConnections.create(project.id, sqliteBody({ engine: "postgres", host: "127.0.0.1", file_path: null }));
  type Connection = ReturnType<typeof server>;
  const ways: ((c: Connection) => unknown)[] = [(c) => databases.disconnect(c, false), (c) => databases.removeConnection(c.id)];
  const save = (connection: Connection) =>
    databases.applyEdits({ connection, project, workdir: null }, { path: { database: "d", schema: "public" }, table: "t", edits: [{ kind: "insert", values: { a: "1" } }], write: false }).catch((e: Error) => e.message);
  for (const close of ways) {
    const early = server();
    const waiting = save(early);
    void Promise.resolve(close(early)).catch(() => {});
    assert.equal(await Promise.race([waiting, until(() => seen.includes("apply")).then(() => "送った")]), "止めました");
    const late = server();
    void save(late);
    await until(() => seen.includes("apply"));
    void Promise.resolve(close(late)).catch(() => {});
    assert.ok(seen.includes("止める"));
    seen.length = 0;
  }
  client.stop();
});

test("行の保存: 接続を切る・消すと、ワーカーで順番を待っている保存も閉じる（SQLite に送った保存は止めないので、閉じる頼みに入れないと流れる）", async () => {
  const core = setup({ features: ["database"] });
  const { store, project } = core;
  new DatabaseSync(path.join(project.repo_path, "app.db")).close();
  const sent: WorkerMessage[] = [];
  const client = new DbWorkerClient(() => ({ send: (m) => void sent.push(m), onMessage: () => {}, onExit: () => {}, kill: () => {} }));
  const databases = databaseServiceOf(core, { client });
  for (const how of ["切る", "消す"]) {
    const connection = store.dbConnections.create(project.id, sqliteBody());
    void databases.applyEdits({ connection, project, workdir: null }, { path: { database: "main", schema: null }, table: "t", edits: [{ kind: "insert", values: { a: "1" } }], write: false }).catch(() => {});
    await until(() => sent.length > 0);
    void Promise.resolve(how === "切る" ? databases.disconnect(connection, false) : databases.removeConnection(connection.id)).catch(() => {});
    const [apply, close] = sent.splice(0) as WorkerRequest[];
    assert.equal(close?.method, "closeMatching");
    const { session } = apply?.params as WorkerMethods["apply"]["params"];
    assert.ok((close?.params as WorkerMethods["closeMatching"]["params"]).prefixes.some((prefix) => session.startsWith(prefix)));
  }
  client.stop();
});
