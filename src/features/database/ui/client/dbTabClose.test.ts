import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { sqlDrafts } from "@/features/database/ui/state/sqlDrafts";
import { canCloseDbTab } from "./dbTabClose";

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
