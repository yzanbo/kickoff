import assert from "node:assert/strict";
import { test } from "vitest";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { NO_DB_TABS, openNewSqlTab } from "@/features/database/ui/dbClientTabs";
import { storage } from "@/features/database/ui/storage";
import { cleanupChatDbStorage } from "./chatSurfaceCleanup";

installMemoryStorage();

test("cleanupChatDbStorage: chat- の保存だけ（tabs・treeOpen・sqlDraft）をキーごと消し、side-・window-・all- は残す", () => {
  const tabs = openNewSqlTab(NO_DB_TABS, 1);
  const keep = ["side-1", "window-1", "all-1"] as const;
  for (const id of ["chat-5", ...keep]) {
    writeSetting(storage.settings.tabs(id), tabs);
    writeSetting(storage.settings.treeOpen(id), [`conn:1`]);
    writeSetting(storage.settings.sqlDraft(`${id}:sql-1`), "select 1");
  }
  // 既に空配列の文字（前の list() 時代の残り）があっても消えること
  localStorage.setItem(storage.settings.treeOpen("chat-9").key, "[]");

  cleanupChatDbStorage();

  assert.equal(localStorage.getItem(storage.settings.tabs("chat-5").key), null);
  assert.equal(localStorage.getItem(storage.settings.treeOpen("chat-5").key), null);
  assert.equal(localStorage.getItem(storage.settings.treeOpen("chat-9").key), null);
  assert.equal(localStorage.getItem(storage.settings.sqlDraft("chat-5:sql-1").key), null);
  assert.deepEqual(readSetting(storage.settings.tabs("chat-5")), NO_DB_TABS);
  assert.deepEqual(readSetting(storage.settings.treeOpen("chat-5")), []);
  assert.equal(readSetting(storage.settings.sqlDraft("chat-5:sql-1")), "");

  for (const id of keep) {
    assert.deepEqual(readSetting(storage.settings.tabs(id)), tabs);
    assert.deepEqual(readSetting(storage.settings.treeOpen(id)), [`conn:1`]);
    assert.equal(readSetting(storage.settings.sqlDraft(`${id}:sql-1`)), "select 1");
  }
});
