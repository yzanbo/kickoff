import assert from "node:assert/strict";
import { test } from "vitest";
import type { DbConnection } from "@shared/database/types";
import { describeView, viewDescribers } from "@/foundation/ui/shell/viewDescribers";
import { writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { NO_DB_TABS, openNewSqlTab, openTableTab, tableTabKey } from "@/features/database/ui/dbClientTabs";
import { dbConnectionsStore } from "@/features/database/ui/state/connectionsStore";
import { storage } from "@/features/database/ui/storage";
import { databaseDescriber } from "./viewDescriber";

installMemoryStorage();

const path = { database: "main", schema: null };

test("DB の画面の説明（get_user_view）: 置き場所の前のタブの接続の名前とテーブル。SQL のタブならテーブルなし、接続が読めなければ番号", () => {
  useTestContributions([viewDescribers.item(databaseDescriber)]);
  dbConnectionsStore.set(91, [{ id: 3, name: "本番 DB" } as DbConnection]);
  const tabs = openTableTab(NO_DB_TABS, { key: tableTabKey(3, path, "users"), kind: "table", connection_id: 3, path, name: "users", object: "table" });
  writeSetting(storage.settings.tabs("side-91"), tabs);
  assert.deepEqual(describeView("db", { projectId: 91, surface: "side-91" }), { kind: "database", connection: "本番 DB", table: "users", project_id: 91 });
  // 別の置き場所（DB だけの別ウィンドウ）は、その置き場所のタブ
  assert.deepEqual(describeView("db", { projectId: 91, surface: "window-91" }), { kind: "database", connection: null, table: null, project_id: 91 });
  writeSetting(storage.settings.tabs("window-91"), openNewSqlTab(NO_DB_TABS, 4));
  assert.deepEqual(describeView("db", { projectId: 91, surface: "window-91" }), { kind: "database", connection: "接続 4", table: null, project_id: 91 });
});

test("DB の画面の説明（get_user_view）: AI に見せない接続は名前もテーブルも返さず、読めていない接続はテーブルの名前を返さない", () => {
  useTestContributions([viewDescribers.item(databaseDescriber)]);
  dbConnectionsStore.set(92, [{ id: 7, name: "顧客 DB", ai_access: "none" } as DbConnection]);
  writeSetting(storage.settings.tabs("project-92"), openTableTab(NO_DB_TABS, { key: tableTabKey(7, path, "customers"), kind: "table", connection_id: 7, path, name: "customers", object: "table" }));
  const hidden = describeView("db", { projectId: 92, surface: "project-92" });
  assert.deepEqual(hidden, { kind: "page", label: "DB（AI に見せない接続なので、接続の名前・テーブルは返しません）", project_id: 92 });
  assert.ok(!JSON.stringify(hidden).includes("顧客") && !JSON.stringify(hidden).includes("customers"));
  writeSetting(storage.settings.tabs("project-93"), openTableTab(NO_DB_TABS, { key: tableTabKey(8, path, "orders"), kind: "table", connection_id: 8, path, name: "orders", object: "table" }));
  assert.deepEqual(describeView("db", { projectId: 93, surface: "project-93" }), { kind: "database", connection: "接続 8", table: null, project_id: 93 });
});
