import { test } from "vitest";
import assert from "node:assert/strict";
import { makeChat } from "@shared/chat/testing";
import { aiOpenedSqlRecent, dbConnectionIdOf, dbConnectionRecentRef, dbConnectionRequest, dbTableOf, dbTableRecentRef, dbTableRequest, dbTablesOf, dbTableTargetOf, type DbTableTarget } from "./dbPaletteModel";

test("DB の接続・テーブルの最近開いたものは、ID から接続とテーブルを読み戻せる（名前にコロンや引用符があっても）", () => {
  const connection = dbConnectionRecentRef(3, 12, "/repo/wt");
  assert.deepEqual(connection, { kind: "dbConnection", id: "12", projectId: 3, worktree: "/repo/wt" });
  assert.equal(dbConnectionIdOf(connection), 12);

  const table: DbTableTarget = { connectionId: 12, path: { database: "app", schema: "public" }, name: 'a:"b"', object: "view" };
  const ref = dbTableRecentRef(3, table, null);
  assert.equal(ref.kind, "dbTable");
  assert.equal(ref.projectId, 3);
  assert.deepEqual(dbTableOf(ref), table);
  // SQLite のように DB・スキーマの名前がない場所も
  const sqlite: DbTableTarget = { connectionId: 1, path: { database: null, schema: null }, name: "users", object: "table" };
  assert.deepEqual(dbTableOf(dbTableRecentRef(1, sqlite, null)), sqlite);
});

test("読めない ID の最近開いたものは null（壊れた JSON・形の違い・知らない種類・数でない接続）", () => {
  const bad = (id: string) => ({ kind: "dbTable", id, projectId: 1 });
  assert.equal(dbTableOf(bad("{")), null);
  assert.equal(dbTableOf(bad('[1,null,null,"table"]')), null);
  assert.equal(dbTableOf(bad('[1,null,null,"index","users"]')), null);
  assert.equal(dbTableOf(bad('["1",null,null,"table","users"]')), null);
  assert.equal(dbTableOf(bad('[1,2,null,"table","users"]')), null);
  assert.equal(dbConnectionIdOf({ kind: "dbConnection", id: "x", projectId: 1 }), null);
  assert.equal(dbConnectionIdOf({ kind: "dbConnection", id: "0", projectId: 1 }), null);
});

test("探す元から開けるテーブル・ビューを並べる（関数・列挙型は除き、同じ接続・場所の同じ名前は 1 つ）", () => {
  const path = { database: "app", schema: "public" };
  const tables = dbTablesOf([
    {
      connection_id: 1,
      path,
      objects: [
        { kind: "table", name: "users" },
        { kind: "view", name: "active_users" },
        { kind: "function", name: "now_utc" },
        { kind: "enum", name: "role" },
      ],
      columns: new Map(),
    },
    { connection_id: 1, path, objects: [{ kind: "table", name: "users" }], columns: new Map() },
    { connection_id: 2, path, objects: [{ kind: "table", name: "users" }], columns: new Map() },
  ]);
  assert.deepEqual(
    tables.map((t) => `${t.connectionId}:${t.object}:${t.name}`),
    ["1:table:users", "1:view:active_users", "2:table:users"],
  );
});

test("aiOpenedSqlRecent: AI が SQL のタブを開いた接続は、頼んだチャットの作業場所の接続として載せる（ほかの種類は null）", () => {
  const lineage = [makeChat(1, { project_id: 5, worktree_path: null }), makeChat(2, { project_id: 5, worktree_path: "/wt" })];
  assert.deepEqual(aiOpenedSqlRecent({ kind: "sql", project_id: 5, connection_id: 7, sql: "select 1", lineage }), dbConnectionRecentRef(5, 7, "/wt"));
  assert.deepEqual(aiOpenedSqlRecent({ kind: "sql", project_id: 5, connection_id: 7, sql: "select 1", lineage: [] }), dbConnectionRecentRef(5, 7, null));
  assert.equal(aiOpenedSqlRecent({ kind: "commit", project_id: 5, worktree: null, hash: "abc", path: null, lineage: [] }), null);
});

test("AI の open_tool_view が指したテーブル（コアの形）は ⌘K と同じテーブルの形になり、最近開いたものから読み戻せる", () => {
  const target = dbTableTargetOf({ connection_id: 4, database: "app", schema: null, name: "orders", object: "view" });
  assert.deepEqual(target, { connectionId: 4, path: { database: "app", schema: null }, name: "orders", object: "view" });
  assert.deepEqual(dbTableOf(dbTableRecentRef(3, target, "/repo/wt")), target);
});

test("「DB」の画面で開く頼み: 接続・テーブルを指し、本体なら作業場所を省く", () => {
  const table: DbTableTarget = { connectionId: 4, path: { database: "app", schema: null }, name: "orders", object: "view" };
  assert.deepEqual(dbConnectionRequest(4, null), { kind: "dbConnection", connectionId: 4 });
  assert.deepEqual(dbConnectionRequest(4, "/wt"), { kind: "dbConnection", connectionId: 4, worktree: "/wt" });
  assert.deepEqual(dbTableRequest(table, "/wt"), { kind: "dbTable", table, worktree: "/wt" });
});
