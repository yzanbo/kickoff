// チャットの AI の DB のツール（kickoff_db の中身）: 見せる接続だけ・承認・読み取りの 1 文だけ・DB 側の読み取り専用・呼び出しごとの接続・履歴
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "vitest";
import type { NewDbConnectionBody } from "@shared/database/api";
import { setup } from "@/app/core/testing/testServer";
import { DbWorkerClient } from "./workerClient";
import { inProcessWorker } from "@/features/database/testing/inProcessWorker";
import type { DbTarget } from "@shared/database/workerProtocol";
import { createDbAiTools, type DbAiApprove } from "./aiTools";
import type { SecretCipher } from "./secrets";
import { databaseServiceOf, makeSqlite, sqliteBody } from "./testing";
import { dbToolGroup } from "./tools";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { callDef, testTurn } from "@/foundation/core/testing/toolCalls";
import type { AiToolDef } from "@/foundation/core/aiTools/tool";

/** このテストの接続（開発の SQLite） */
const devBody = (patch: Partial<NewDbConnectionBody> = {}) => sqliteBody({ name: "開発", environment: "dev", ...patch });

/** テストのコアと、同じ DB の上に組んだ DB クライアントのサービス（AI のツールが使う物） */
function withService(secretCipher: SecretCipher | null = null) {
  const ctx = setup({ features: ["database"] });
  return { ...ctx, databases: databaseServiceOf(ctx, { secretCipher }) };
}

function prepare() {
  const ctx = withService();
  const db = new DatabaseSync(path.join(ctx.project.repo_path, "app.db"));
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE posts (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), title TEXT);
    INSERT INTO users (name) VALUES ('a'), ('b');
  `);
  db.close();
  const chat = ctx.store.chats.create({ project_id: ctx.project.id, provider: "claude", title: "c", status: "completed" });
  const tools = createDbAiTools(ctx.databases, { project: ctx.project, workdir: null, chatId: chat.id });
  return { ...ctx, tools };
}

const allow: DbAiApprove = async () => null;

test("AI の DB のツール: 見せない接続は一覧に出さず名前でも使えない。1 つだけなら名前を省ける", async () => {
  const { store, project, tools, databases } = prepare();
  assert.equal(databases.hasAiConnections(project.id), false);
  store.dbConnections.create(project.id, devBody({ name: "本番", ai_access: "none" }));
  assert.equal(databases.hasAiConnections(project.id), false);
  assert.match(tools.connections(), /AI に見せる DB の接続がありません/);
  await assert.rejects(tools.objects({ connection: "本番" }), /AI に見せる接続はありません/);

  store.dbConnections.create(project.id, devBody());
  assert.equal(databases.hasAiConnections(project.id), true);
  const list = tools.connections();
  assert.match(list, /開発/);
  assert.ok(!list.includes("本番") && !list.includes("app.db"));
  const objects = await tools.objects({ search: "user" });
  assert.match(objects, /- users（table）/);
  assert.ok(!objects.includes("posts"));
  const described = await tools.describe({ table: "posts" });
  assert.match(described, /- user_id INTEGER/);
  assert.match(described, /\(user_id\) → users\(id\)/);
});

test("AI の DB のツール: つなぐときにコマンドを流す接続は使わない（準備だけの接続は使える）", async () => {
  const { store, project, tools } = prepare();
  const prep = { prepare: [], cleanup: [], tunnel: null, password: null, my_ip_url: null };
  store.dbConnections.create(project.id, devBody({ name: "準備だけ", prep: { ...prep, prepare: ["echo hi"] } }));
  store.dbConnections.create(project.id, devBody({ name: "ステージング", engine: "postgres", file_path: null, host: "db", prep: { ...prep, password: "op read x" } }));
  await assert.rejects(tools.objects({ connection: "ステージング" }), /つなぐときにコマンドを流す接続なので、AI からは使えません/);
  assert.match(await tools.objects({ connection: "準備だけ" }), /- users（table）/);
});

test("AI の DB のツール: 読み取りの 1 文だけ流し、結果をデータの印で包む。履歴に AI の印で残る", async () => {
  const { store, project, tools } = prepare();
  const c = store.dbConnections.create(project.id, devBody());
  const text = await tools.query({ sql: "select id, name from users order by id" }, allow);
  assert.match(text, /<db_data>\nid\tname\n1\ta\n2\tb\n<\/db_data>/);
  await assert.rejects(tools.query({ sql: "delete from users" }, allow), /読み取りの文/);
  await assert.rejects(tools.query({ sql: "select 1; select 2" }, allow), /1 つの文だけ/);
  await assert.rejects(tools.query({ sql: "select * from missing_table" }, allow), /no such table/);
  const history = store.dbQueryHistory.list(c.id, 10);
  assert.deepEqual(
    history.map((h) => [h.sql, h.ran_by, h.row_count, h.error !== null]),
    [
      ["select * from missing_table", "ai", null, true],
      ["select id, name from users order by id", "ai", 2, false],
    ],
  );
  // 判定で断った文は流さないので、履歴にも残らない
  assert.equal(history.length, 2);
});

test("AI の DB のツール: 読み取り専用でない接続でも DB 側は読み取り専用で、呼び出しごとに新しい接続を開いて閉じる。AI 用のユーザーがあればそれでつなぐ", async () => {
  const ctx = prepare();
  const { store, project } = ctx;
  const client = new DbWorkerClient(inProcessWorker);
  const calls: { method: string; session?: string; target?: DbTarget }[] = [];
  const request = client.request.bind(client);
  client.request = ((method: string, params: { session?: string; target?: DbTarget }, opts?: unknown) => {
    calls.push({ method, session: params.session, target: params.target });
    return request(method as never, params as never, opts as never);
  }) as typeof client.request;
  const databases = databaseServiceOf(ctx, { client });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  const tools = createDbAiTools(databases, { project, workdir: null, chatId: chat.id });
  const c = store.dbConnections.create(project.id, { ...devBody({ read_only: false }), password: "p", ai_username: "reader", ai_password: "ai-p" });
  await tools.query({ sql: "select 1" }, allow);
  await tools.query({ sql: "select 2" }, allow);
  const queries = calls.filter((x) => x.method === "export");
  assert.equal(queries.length, 2);
  for (const q of queries) {
    assert.equal(q.target?.read_only, true);
    assert.equal(q.target?.username, "reader");
    assert.equal(q.target?.password, "ai-p");
    assert.match(q.session ?? "", new RegExp(`^ai:${c.id}:`));
  }
  assert.notEqual(queries[0].session, queries[1].session);
  assert.deepEqual(
    calls.filter((x) => x.method === "close").map((x) => x.session),
    queries.map((q) => q.session),
  );
  client.stop();
});

test("AI の DB のツール: 承認して見せる接続は、流す前に聞き、断られたら流さない（流せない文は聞かない）", async () => {
  const { store, project, tools } = prepare();
  const c = store.dbConnections.create(project.id, devBody({ ai_access: "ask" }));
  const asked: { connection: string; sql: string }[] = [];
  const deny: DbAiApprove = async (r) => {
    asked.push(r);
    return "利用者が断りました";
  };
  await assert.rejects(tools.query({ connection: "開発", sql: "select 1" }, deny), /利用者が断りました/);
  assert.deepEqual(asked, [{ connection: "開発", sql: "select 1" }]);
  await assert.rejects(tools.query({ sql: "drop table users" }, deny), /読み取りの文/);
  assert.equal(asked.length, 1);
  assert.equal(store.dbQueryHistory.list(c.id, 10).length, 0);
  assert.match(await tools.query({ sql: "select 1 as one" }, allow), /one\n1/);
  // 一覧・構造は聞かずに読める
  assert.match(await tools.objects({}), /users/);
});

test("AI の DB のツール: 保存したパスワードをキーチェーンで開けなければ、利用者に右サイドバーの DB から接続し直してもらうよう返す", async () => {
  const secretCipher = { encrypt: async (plain: string) => plain, decrypt: async () => Promise.reject(new Error("User denied")) };
  const { store, project, databases } = withService(secretCipher);
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  const tools = createDbAiTools(databases, { project, workdir: null, chatId: chat.id });
  const body = await databases.vault.seal({ ...devBody({ name: "本番", engine: "postgres", host: "127.0.0.1", port: 1, file_path: null, ai_access: "allow" }), password: "p" });
  store.dbConnections.create(project.id, body);
  await assert.rejects(tools.objects({}), /「本番」の保存したパスワードを読めませんでした.*利用者に右サイドバーの DB から接続し直してもらってください/);
  await assert.rejects(tools.query({ sql: "select 1" }, allow), /右サイドバーの DB から接続し直して/);
});

test("AI の DB のツール: 100 行を超えたら、すべての行を CSV に書き出して場所と頭の 100 行を返し、履歴には全体の行数", async () => {
  const { store, project, databases } = prepare();
  const db = new DatabaseSync(path.join(project.repo_path, "app.db"));
  const insert = db.prepare("INSERT INTO users (name) VALUES (?)");
  for (let i = 0; i < 298; i++) insert.run(`u${i}`);
  db.close();
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c2", status: "completed" });
  const tools = createDbAiTools(databases, { project, workdir: null, chatId: chat.id });
  const c = store.dbConnections.create(project.id, devBody());
  const text = await tools.query({ sql: "select id, name from users order by id" }, allow);
  assert.match(text, /全 300 行のうち頭の 100 行/);
  const file = JSON.parse(/CSV に書き出した: (".*?")（/.exec(text)![1]) as string;
  assert.ok(file.startsWith(path.join(databases.exportRoot, String(chat.id)) + path.sep));
  const lines = fs.readFileSync(file, "utf8").trimEnd().split("\n");
  assert.equal(lines.length, 301);
  assert.deepEqual(lines.slice(0, 2), ["id,name", "1,a"]);
  assert.equal(store.dbQueryHistory.list(c.id, 1)[0].row_count, 300);
  // チャットを消すと CSV も消える
  databases.forgetChatExports([chat.id]);
  assert.equal(fs.existsSync(file), false);
});

test("AI の DB のツール: timeout_minutes を付けたら、自由に見せる接続でも時間を添えて聞き、断られたら流さない。止めたチャットの SQL は流さない", async () => {
  const { store, project, tools } = prepare();
  const c = store.dbConnections.create(project.id, devBody({ ai_access: "allow" }));
  const asked: unknown[] = [];
  const deny: DbAiApprove = async (r) => {
    asked.push(r);
    return "利用者が断りました";
  };
  await assert.rejects(tools.query({ sql: "select 1", timeout_minutes: 10 }, deny), /利用者が断りました/);
  assert.deepEqual(asked, [{ connection: "開発", sql: "select 1", timeout_minutes: 10 }]);
  // 付けなければ聞かない
  assert.match(await tools.query({ sql: "select 1 as one" }, deny), /one\n1/);
  assert.equal(asked.length, 1);
  assert.match(await tools.query({ sql: "select 2 as two", timeout_minutes: 10 }, allow), /two\n2/);

  const stopped = new AbortController();
  stopped.abort();
  const before = store.dbQueryHistory.list(c.id, 10).length;
  await assert.rejects(tools.query({ sql: "select 3" }, allow, stopped.signal), /チャットの作業を止めたので、SQL も止めました/);
  assert.equal(store.dbQueryHistory.list(c.id, 10).length, before);
});

test("AI の DB のツール: キーチェーンの許可を待つ間にチャットを止めたら、SQL を送らず履歴にも残さない", async () => {
  let asked!: () => void;
  const waiting = new Promise<void>((r) => (asked = r));
  let release!: () => void;
  const released = new Promise<void>((r) => (release = r));
  // 復号はキーチェーンの許可を待つ（止めるまで返さない）
  const secretCipher = {
    encrypt: async (plain: string) => plain,
    decrypt: async (sealed: string) => {
      asked();
      await released;
      return sealed;
    },
  };
  const { store, project, databases } = withService(secretCipher);
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  const tools = createDbAiTools(databases, { project, workdir: null, chatId: chat.id });
  const body = await databases.vault.seal({ ...devBody({ name: "本番", engine: "postgres", host: "127.0.0.1", port: 1, file_path: null, ai_access: "allow" }), password: "p" });
  const c = store.dbConnections.create(project.id, body);
  const stop = new AbortController();
  const running = tools.query({ sql: "select 1" }, allow, stop.signal);
  await waiting;
  stop.abort();
  release();
  await assert.rejects(running, /チャットの作業を止めたので、SQL も止めました/);
  assert.deepEqual(store.dbQueryHistory.list(c.id, 10), []);
});

test("kickoff_db の組: 共通の接続を使えるのは共通のチャットの AI だけ（プロジェクトのチャットには出さない）。共通のチャットにもほかのプロジェクトの接続は出さない", async () => {
  const { store, project, databases } = withService();
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  store.dbConnections.create(common.id, devBody({ name: "共有", file_path: makeSqlite(tempDir()) }));
  const group = dbToolGroup(databases, store);
  const chatOf = (projectId: number) => store.chats.create({ project_id: projectId, provider: "claude", title: "c", status: "completed" }).id;
  const turnOf = (projectId: number) => testTurn({ projectId, chatId: chatOf(projectId) });
  const run = (tools: AiToolDef[], name: string, args: Record<string, unknown> = {}) => callDef(tools.find((t) => t.name === name)!, args);
  // プロジェクトに AI に見せる接続がなければ、共通の接続があってもプロジェクトのチャットには組ごと出さない
  assert.equal(group.open(turnOf(project.id)), null);
  const commonTools = group.open(turnOf(common.id))!;
  assert.match(await run(commonTools, "db_connections"), /共有/);
  assert.match(await run(commonTools, "db_objects", { search: "user" }), /- users（table）/);

  store.dbConnections.create(project.id, devBody({ name: "プロジェクトの DB" }));
  assert.ok(!(await run(commonTools, "db_connections")).includes("プロジェクトの DB"));
  await assert.rejects(run(commonTools, "db_objects", { connection: "プロジェクトの DB" }), /AI に見せる接続はありません/);
  const projectTools = group.open(turnOf(project.id))!;
  const listed = await run(projectTools, "db_connections");
  assert.ok(listed.includes("プロジェクトの DB") && !listed.includes("共有"));
  await assert.rejects(run(projectTools, "db_objects", { connection: "共有" }), /AI に見せる接続はありません/);
});
