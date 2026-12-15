import assert from "node:assert/strict";
import { beforeEach, test } from "vitest";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { readSetting } from "@/foundation/ui/storage";
import { storage } from "@/features/database/ui/storage";
import { ALL_DB_ROUTE } from "@/features/database/ui/state/allDbSelection";
import { dbSurfaceKey } from "@/features/database/ui/state/surface";
import { openSqlInChat } from "./openSqlInChat";

installMemoryStorage();
beforeEach(() => localStorage.clear());

test("openSqlInChat: 通常チャットはツールパネルの DB に dbSql 頼み（worktree 付きなら作業場所も）を渡す", () => {
  const calls: { projectId: number; view: string; request: unknown }[] = [];
  const openTool = (projectId: number, view: string, request?: unknown) => {
    calls.push({ projectId, view, request });
    return true;
  };

  openSqlInChat({ id: 2, project_id: 1, parent_chat_id: null, worktree_path: null }, { id: 7 }, "SELECT 1;", {
    isCommon: () => false,
    openTool: openTool as never,
  });
  openSqlInChat({ id: 3, project_id: 1, parent_chat_id: 2, worktree_path: "/repo/wt-a" }, { id: 7 }, "SELECT 2;", {
    isCommon: () => false,
    openTool: openTool as never,
  });

  assert.deepEqual(calls, [
    { projectId: 1, view: "db", request: { kind: "dbSql", connectionId: 7, sql: "SELECT 1;" } },
    { projectId: 1, view: "db", request: { kind: "dbSql", connectionId: 7, sql: "SELECT 2;", worktree: "/repo/wt-a" } },
  ]);
});

test("openSqlInChat: 共通チャットはメインのウィンドウでは全 DB に新しい SQL タブと下書きを保存して全 DB へ移る", async () => {
  const navigated: unknown[] = [];
  let openedTool = 0;

  await openSqlInChat({ id: 13, project_id: 3, parent_chat_id: null, worktree_path: null }, { id: 9 }, "SELECT * FROM users;", {
    isCommon: () => true,
    isPopout: () => false,
    openTool: () => {
      openedTool++;
      return true;
    },
    goToAllDb: (route) => navigated.push(route),
    confirmLeave: async () => true,
  });

  assert.equal(openedTool, 0);
  const surfaceKey = dbSurfaceKey({ kind: "all", projectId: 3 });
  const tabs = readSetting(storage.settings.tabs(surfaceKey));
  assert.ok(tabs.active);
  assert.equal(readSetting(storage.settings.sqlDraft(`${surfaceKey}:${tabs.active}`)), "SELECT * FROM users;");
  assert.equal(readSetting(storage.settings.allSelected), "3:9");
  assert.deepEqual(navigated, [ALL_DB_ROUTE]);
});

test("openSqlInChat: 共通チャットで別ウィンドウ内からはメインのウィンドウへ databaseSql を転送する", () => {
  const posted: { type: string; payload: unknown }[] = [];
  openSqlInChat({ id: 13, project_id: 3, parent_chat_id: null, worktree_path: null }, { id: 9 }, "SELECT 9;", {
    isCommon: () => true,
    isPopout: () => true,
    postMain: ((type: string, payload: unknown) => {
      posted.push({ type, payload });
    }) as never,
  });
  assert.equal(posted.length, 1);
  assert.equal(posted[0].type, "open");
  assert.deepEqual(posted[0].payload, {
    target: { kind: "databaseSql", chat: { id: 13, project_id: 3, parent_chat_id: null, worktree_path: null }, connectionId: 9, sql: "SELECT 9;" },
    options: {},
  });
});
