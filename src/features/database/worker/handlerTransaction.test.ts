// DB ワーカーのトランザクション: 接続が切れる・DB が自分で取り消すと、次の文がトランザクションの外で流れてしまうのを防ぐ
import assert from "node:assert/strict";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "vitest";
import type { DbTarget, WorkerRequest } from "@shared/database/workerProtocol";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { until } from "@/foundation/core/testing/until";
import { createWorkerHandler } from "./handler";
import { fakePostgres } from "./testing/fakePostgres";

const query = (id: number, target: DbTarget, sql: string): WorkerRequest => ({ id, method: "query", params: { session: "s", target, sql, max_rows: 10 } });

test("DB ワーカー: 使っていない間に接続が切れてトランザクションが消えたら、次の文を流さずに知らせる。知らせたあとの文は、つなぎ直して流す", async (t) => {
  const db = await fakePostgres({ status: "T" });
  let clock = 0;
  const handler = createWorkerHandler(undefined, { sessionIdleMs: 1000, now: () => clock });
  t.onTestFinished(() => handler.closeAll());
  const first = handler.handle(query(1, db.target, "select 1"));
  await until(() => db.statements.length === 1);
  db.finish();
  await first;
  db.hangUp();
  // 使っていないからと閉じると、消えたことを知らせる前に忘れてしまう
  clock = 2000;
  assert.deepEqual(await handler.closeIdle(), []);
  const update = await handler.handle(query(2, db.target, "update t set a = 1"));
  assert.ok(!update.ok);
  assert.match(update.error, /コミットしていない変更は残っていません/);
  assert.equal(update.in_transaction, false);
  assert.deepEqual(db.statements, ["select 1"]);
  const again = handler.handle(query(3, db.target, "select 2"));
  await until(() => db.statements.length === 2);
  db.hangUp();
  await again;
});

test("DB ワーカー: 文を流している途中に接続が切れたら、その失敗に、変更が残っていないことを添える", async (t) => {
  const db = await fakePostgres({ status: "T" });
  const closed: string[] = [];
  const handler = createWorkerHandler((e) => e.event === "session" && !e.open && closed.push(e.name));
  t.onTestFinished(() => handler.closeAll());
  const running = handler.handle(query(1, db.target, "update t set a = 1"));
  await until(() => db.statements.length === 1);
  db.hangUp();
  const failed = await running;
  assert.ok(!failed.ok);
  assert.match(failed.error, /コミットしていない変更は残っていません/);
  assert.equal(failed.in_transaction, false);
  assert.deepEqual(closed, ["s"]);
});

test("DB ワーカー: DB が文の失敗と一緒にトランザクションを取り消したら、そのことを添える。取り消されていない失敗には添えない", async (t) => {
  const file = path.join(tempDir(), "t.db");
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE t (a INTEGER UNIQUE); INSERT INTO t VALUES (1);");
  db.close();
  const target: DbTarget = { engine: "sqlite", host: null, port: null, database: null, username: null, password: null, file, ssl: null, read_only: false };
  const handler = createWorkerHandler();
  t.onTestFinished(() => handler.closeAll());
  await handler.handle(query(1, target, "begin"));
  await handler.handle(query(2, target, "insert into t values (2)"));
  const kept = await handler.handle(query(3, target, "insert into t values (1)"));
  assert.ok(!kept.ok);
  assert.doesNotMatch(kept.error, /残っていません/);
  assert.equal(kept.in_transaction, true);
  const gone = await handler.handle(query(4, target, "insert or rollback into t values (1)"));
  assert.ok(!gone.ok);
  assert.match(gone.error, /UNIQUE constraint failed[\s\S]*コミットしていない変更は残っていません/);
  assert.equal(gone.in_transaction, false);
  // 何もせずに済んだと返すと、消えた変更をコミットできたように見える
  const commit = await handler.handle({ id: 5, method: "commit", params: { session: "s" } });
  assert.match(commit.ok ? "" : commit.error, /コミットできません/);
});

test("DB ワーカー: 失敗した途中のコミットを DB が取り消したら、コミットの失敗にする（ボタンも、書いて流した COMMIT も）", async (t) => {
  const db = await fakePostgres({ status: "T" });
  const handler = createWorkerHandler();
  t.onTestFinished(() => handler.closeAll());
  const failed = handler.handle(query(1, db.target, "select x"));
  await until(() => db.statements.length === 1);
  db.finish();
  await failed;
  const typed = handler.handle(query(2, db.target, "-- 済んだら\ncommit"));
  await until(() => db.statements.length === 2);
  // PostgreSQL は、失敗した途中の COMMIT に、失敗ではなく ROLLBACK と答える
  db.complete("ROLLBACK");
  const typedAnswer = await typed;
  assert.match(typedAnswer.ok ? "" : typedAnswer.error, /コミットできませんでした/);
  const button = handler.handle({ id: 3, method: "commit", params: { session: "s" } });
  await until(() => db.statements.length === 3);
  db.complete("ROLLBACK");
  const buttonAnswer = await button;
  assert.ok(!buttonAnswer.ok);
  assert.match(buttonAnswer.error, /コミットできませんでした[\s\S]*コミットしていない変更は残っていません/);
  assert.equal(buttonAnswer.in_transaction, false);
});

test("DB ワーカー: DB の失敗で終わったコミットは、トランザクションの終わりまで見てから返す（途中のままと返すと、次の文だけがコミットされる）", async (t) => {
  const db = await fakePostgres({ status: "T" });
  const handler = createWorkerHandler();
  t.onTestFinished(() => handler.closeAll());
  const first = handler.handle(query(1, db.target, "select 1"));
  await until(() => db.statements.length === 1);
  db.finish();
  await first;
  const commit = handler.handle({ id: 2, method: "commit", params: { session: "s" } });
  await until(() => db.statements.length === 2);
  const settle = db.failFirst();
  // 別の接続の文が届くまで待つ（その間に、コミットの失敗は受け終わる）
  const other = handler.handle({ id: 3, method: "query", params: { session: "other", target: db.target, sql: "select 2", max_rows: 10 } });
  await until(() => db.statements.length === 3);
  settle();
  const answer = await commit;
  assert.match(answer.ok ? "" : answer.error, /コミットしていない変更は残っていません/);
  assert.equal(!answer.ok && answer.in_transaction, false);
  db.finish();
  await other;
  db.hangUp();
});

test("DB ワーカー: 流し終えたあとの自動のコミットが失敗したら、その文の失敗にする（遅らせた制約）", async (t) => {
  const db = await fakePostgres();
  const handler = createWorkerHandler();
  t.onTestFinished(() => handler.closeAll());
  const insert = handler.handle(query(1, db.target, "insert into t values (1)"));
  await until(() => db.statements.length === 1);
  db.complete("INSERT 0 1", { failSync: true });
  const answer = await insert;
  assert.match(answer.ok ? "" : answer.error, /止めた文/);
  assert.equal(!answer.ok && answer.in_transaction, false);
});

test("DB ワーカー: 書いて流した ROLLBACK は、取り消せたので失敗にしない（入れ子のコメントのあとでも）", async (t) => {
  const db = await fakePostgres({ status: "T" });
  const handler = createWorkerHandler();
  t.onTestFinished(() => handler.closeAll());
  const rollback = handler.handle(query(1, db.target, "/* a /* b */ c */ rollback"));
  await until(() => db.statements.length === 1);
  db.complete("ROLLBACK");
  assert.equal((await rollback).ok, true);
  db.hangUp();
});

test("DB ワーカー: コミットの途中で接続が切れたら、コミットできたかは分からないと伝える", async (t) => {
  const db = await fakePostgres({ status: "T" });
  const handler = createWorkerHandler();
  t.onTestFinished(() => handler.closeAll());
  const first = handler.handle(query(1, db.target, "select 1"));
  await until(() => db.statements.length === 1);
  db.finish();
  await first;
  const commit = handler.handle({ id: 2, method: "commit", params: { session: "s" } });
  await until(() => db.statements.length === 2);
  db.hangUp();
  const answer = await commit;
  assert.ok(!answer.ok);
  assert.match(answer.error, /コミットできたかは分かりません/);
  assert.equal(answer.in_transaction, false);
});

test("DB ワーカー: 行の保存のコミットの途中で接続が切れたら（接続を切ると、流している保存も閉じる）、保存できたかは分からないと伝える", async (t) => {
  const db = await fakePostgres();
  const handler = createWorkerHandler();
  t.onTestFinished(() => handler.closeAll());
  const apply = handler.handle({ id: 1, method: "apply", params: { session: "s", target: db.target, statements: [{ sql: "insert into t values (1)", params: [], expect: null }] } });
  for (const [i, tag] of ["BEGIN", "INSERT 0 1"].entries()) {
    await until(() => db.statements.length === i + 1);
    db.complete(tag);
  }
  await until(() => db.statements.length === 3);
  assert.equal(db.statements[2], "COMMIT");
  db.hangUp();
  const answer = await apply;
  assert.ok(!answer.ok);
  assert.match(answer.error, /コミットできたかは分かりません/);
});
