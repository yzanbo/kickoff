// AI の画面を開くツール（open_tool_view）が「DB」の画面の接続とテーブルを引く
import assert from "node:assert/strict";
import { test } from "vitest";
import type { DbObject } from "@shared/database/types";
import { testStore } from "@/app/core/testing/testStore";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { createAiConnections } from "./aiConnections";
import { dbAiItems, splitDbItem } from "./paletteItems";

test("splitDbItem: 接続の名前（「/」を含んでもよい。長い名前から）とテーブルに分ける。合う接続がなければ頭の「/」まで", () => {
  const conns = [{ name: "dev" }, { name: "dev/replica" }];
  assert.deepEqual(splitDbItem(conns, "DEV"), { connection: "dev", table: null });
  assert.deepEqual(splitDbItem(conns, "dev/users"), { connection: "dev", table: "users" });
  assert.deepEqual(splitDbItem(conns, "dev/replica/public.users"), { connection: "dev/replica", table: "public.users" });
  assert.deepEqual(splitDbItem(conns, "本番/users"), { connection: "本番", table: "users" });
  assert.deepEqual(splitDbItem(conns, "本番"), { connection: "本番", table: null });
});

test("dbAiItems: AI に見せる接続とそのテーブル・ビューを引き、見せない接続は名前を出さずに断る（テーブルを確かめにもつながない）", async () => {
  const store = testStore();
  const project = store.projects.create({ name: "p", repo_path: tempDir(), provider: "claude" });
  const conn = (name: string, ai_access: "none" | "allow") =>
    store.dbConnections.create(project.id, { name, engine: "sqlite", environment: "dev", host: null, port: null, database: null, username: null, file_path: "app.db", ssl: null, read_only: false, ai_access });
  conn("本番", "none");
  const dev = conn("開発", "allow");
  const connected: string[] = [];
  const objects: DbObject[] = [
    { kind: "table", name: "users" },
    { kind: "view", name: "active_users" },
    { kind: "function", name: "now_utc" },
  ];
  const items = dbAiItems({
    databases: {
      ...createAiConnections((id) => store.dbConnections.list(id)),
      databases: async (scope) => {
        connected.push(`${scope.connection.name}@${scope.workdir ?? "本体"}`);
        return { databases: ["main"], current: "main", has_schemas: false };
      },
      objects: async () => objects,
    },
    project: (id) => store.projects.get(id),
  });
  const place = { projectId: project.id, worktree: "/wt/a", workdir: "/wt/a", common: false };
  assert.deepEqual(await items.resolve(place, "開発"), { item: { kind: "db_connection", connection_id: dev.id }, label: "DB の接続「開発」" });
  assert.deepEqual(await items.resolve(place, "開発/users"), {
    item: { kind: "db_table", connection_id: dev.id, database: "main", schema: null, name: "users", object: "table" },
    label: "テーブル「users」",
  });
  assert.equal((await items.resolve(place, "開発/active_users")).label, "ビュー「active_users」");
  // チャットの作業場所でつなぐ
  assert.deepEqual(connected, ["開発@/wt/a", "開発@/wt/a"]);
  await assert.rejects(items.resolve(place, "開発/now_utc"), /接続「開発」に「now_utc」というテーブル・ビューはありません（db_objects で一覧）/);
  await assert.rejects(items.resolve(place, "本番"), /「本番」という AI に見せる接続はありません/);
  await assert.rejects(items.resolve(place, "本番/users"), /「本番」という AI に見せる接続はありません/);
  assert.equal(connected.length, 3);
});
