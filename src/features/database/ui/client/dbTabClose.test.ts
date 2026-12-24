import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { sqlDrafts } from "@/features/database/ui/state/sqlDrafts";
import { canCloseDbTab, takeGoneConnections } from "./dbTabClose";

installMemoryStorage();

test("canCloseDbTab: 打った直後に SQL のタブを閉じても、書きかけは残らない", async () => {
  const win = new EventTarget();
  vi.stubGlobal("window", win);
  sqlDrafts.type("side-1", "sql-a", "select 1");
  assert.equal(await canCloseDbTab({ projectId: 1, surfaceKey: "side-1", connection: undefined }, { key: "sql-a", kind: "sql", connection_id: 1, title: "SQL 1" }), true);
  // 待っている文があれば、ここで保存される
  win.dispatchEvent(new Event("pagehide"));
  assert.equal(sqlDrafts.read("side-1", "sql-a"), "");
});

test("takeGoneConnections: 消えた接続の SQL のタブの書きかけだけを消す", () => {
  vi.stubGlobal("window", new EventTarget());
  const sqlTab = (key: string, connection_id: number) => ({ key, kind: "sql" as const, connection_id, title: "SQL 1" });
  sqlDrafts.type("side-2", "消えた", "select 1");
  sqlDrafts.type("side-2", "残る", "select 2");
  const table = { key: "表", kind: "table" as const, connection_id: 1, path: { database: null, schema: null }, name: "t", object: "table" as const };
  assert.deepEqual(takeGoneConnections("side-2", [sqlTab("消えた", 1), table, sqlTab("残る", 2)], (id) => id === 2), [1, 1]);
  assert.deepEqual([sqlDrafts.read("side-2", "消えた"), sqlDrafts.read("side-2", "残る")], ["", "select 2"]);
  sqlDrafts.discard("side-2", "残る");
});
