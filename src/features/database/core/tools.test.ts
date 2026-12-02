// SQL のタブに SQL を入れて開くツール（kickoff_chat の open_sql）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { testStore } from "@/app/core/testing/testStore";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { callDef, testTurn } from "@/foundation/core/testing/toolCalls";
import { createAiConnections } from "./aiConnections";
import { openSqlToolGroup } from "./tools";

test("open_sql: AI に見せる接続だけを選べ（1 つなら省ける）、見せない接続は名前を出さずに断る", async () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: tempDir(), provider: "claude" });
  const root = store.chats.create({ project_id: project.id, provider: "claude", title: "根", status: "completed" });
  const child = store.chats.create({ project_id: project.id, provider: "claude", title: "子", status: "completed", parent_chat_id: root.id });
  const published: BusEvent[] = [];
  const [tool] = openSqlToolGroup({ store, databases: createAiConnections((id) => store.dbConnections.list(id)), publish: (e) => published.push(e) }).open(testTurn({ chatId: child.id }))!;
  const openSql = (args: Record<string, unknown>) => callDef(tool, args);
  const conn = (name: string, ai_access: "none" | "allow") =>
    store.dbConnections.create(project.id, { name, engine: "sqlite", environment: "dev", host: null, port: null, database: null, username: null, file_path: "app.db", ssl: null, read_only: false, ai_access });
  await assert.rejects(openSql({ sql: "SELECT 1" }), /AI に見せる DB の接続がありません/);
  conn("本番", "none");
  const dev = conn("開発", "allow");
  assert.match(await openSql({ sql: "  UPDATE users SET name = 'a' WHERE id = 1;  " }), /接続「開発」の新しい SQL のタブ/);
  const e = published[0];
  assert.ok(e.type === "open_view" && e.request.kind === "sql");
  assert.deepEqual([e.request.connection_id, e.request.sql, e.request.lineage.map((c) => c.id)], [dev.id, "UPDATE users SET name = 'a' WHERE id = 1;", [root.id, child.id]]);
  await assert.rejects(openSql({ sql: "SELECT 1", connection: "本番" }), /「本番」という AI に見せる接続はありません/);
  conn("ステージング", "allow");
  await assert.rejects(openSql({ sql: "SELECT 1" }), /connection に接続の名前/);
  assert.equal(published.length, 1);
});

test("open_sql: 共通のチャットは共通の接続だけ、プロジェクトのチャットはそのプロジェクトの接続だけを選べる", async () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: tempDir(), provider: "claude" });
  const common = store.projects.create({ name: "共通", repo_path: tempDir(), provider: "claude", kind: "common" });
  const conn = (projectId: number, name: string) =>
    store.dbConnections.create(projectId, { name, engine: "sqlite", environment: "dev", host: null, port: null, database: null, username: null, file_path: "/tmp/app.db", ssl: null, read_only: false, ai_access: "allow" });
  const shared = conn(common.id, "共有");
  conn(project.id, "開発");
  const published: BusEvent[] = [];
  const group = openSqlToolGroup({ store, databases: createAiConnections((id) => store.dbConnections.list(id)), publish: (e) => published.push(e) });
  const toolOf = (projectId: number) => group.open(testTurn({ chatId: store.chats.create({ project_id: projectId, provider: "claude", title: "c", status: "completed" }).id }))![0];
  const fromCommon = toolOf(common.id);
  assert.match(await callDef(fromCommon, { sql: "SELECT 1" }), /接続「共有」/);
  await assert.rejects(callDef(fromCommon, { sql: "SELECT 1", connection: "開発" }), /「開発」という AI に見せる接続はありません/);
  await assert.rejects(callDef(toolOf(project.id), { sql: "SELECT 1", connection: "共有" }), /「共有」という AI に見せる接続はありません/);
  const e = published[0];
  assert.ok(e.type === "open_view" && e.request.kind === "sql");
  assert.deepEqual([e.request.project_id, e.request.connection_id], [common.id, shared.id]);
});
