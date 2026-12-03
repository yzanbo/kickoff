import assert from "node:assert/strict";
import { test } from "vitest";
import type { DbConnection } from "@shared/database/types";
import { writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { NO_DB_TABS, openTableTab, tableTabKey } from "@/features/database/ui/dbClientTabs";
import { dbConnectionsStore } from "@/features/database/ui/state/connectionsStore";
import { dbSurfaceKey } from "@/features/database/ui/state/surface";
import { storage } from "@/features/database/ui/storage";
import { describeAllDb } from "./allDbUserView";

installMemoryStorage();

const path = { database: "main", schema: null };

test("全 DB の説明（get_user_view）: 右の DB クライアント（all-<プロジェクト>）の前のタブ。AI に見せない接続は名前もテーブルも出さない", () => {
  assert.equal(describeAllDb(), null);
  dbConnectionsStore.set(71, [{ id: 1, name: "共通の DB", ai_access: "allow" } as DbConnection, { id: 2, name: "本番の顧客", ai_access: "none" } as DbConnection]);
  const surface = dbSurfaceKey({ kind: "all", projectId: 71 });
  writeSetting(storage.settings.allSelected, "71:1");
  writeSetting(storage.settings.tabs(surface), openTableTab(NO_DB_TABS, { key: tableTabKey(1, path, "users"), kind: "table", connection_id: 1, path, name: "users", object: "table" }));
  assert.deepEqual(describeAllDb(), { kind: "database", connection: "共通の DB", table: "users", project_id: 71 });
  writeSetting(storage.settings.allSelected, "71:2");
  writeSetting(storage.settings.tabs(surface), openTableTab(NO_DB_TABS, { key: tableTabKey(2, path, "customers"), kind: "table", connection_id: 2, path, name: "customers", object: "table" }));
  const hidden = JSON.stringify(describeAllDb());
  assert.ok(!hidden.includes("本番の顧客") && !hidden.includes("customers"), hidden);
});
