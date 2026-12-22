// API のテスト: DB の控えの知らせ（取る・見つける・閉じるの中身は keeper.test.ts）
import assert from "node:assert/strict";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { rememberReplaced } from "./replaced";

test("控えを取らない起動（メモリの DB）では、知らせはなく、閉じても何も起きない", async () => {
  const { api } = setup({ features: ["dbBackup"] });
  assert.deepEqual((await api("GET /api/db-backup")).body, { notice: null });
  assert.equal((await api("POST /api/db-backup/dismiss")).status, 204);
});

test("控えに戻したあとの知らせ: 閉じるまで残り、あとの起動で済んだ直しの分も足す", async () => {
  const { api, k } = setup({ features: ["dbBackup"] });
  const plan = { kind: "restore" as const, backupAt: Date.UTC(2026, 11, 21), undoDb: [["kickoff.db.broken-1", "kickoff.db"] as const], undoFolders: [] };
  rememberReplaced(k.db, plan, [{ text: "タスク", path: "/t" }], "/data");
  rememberReplaced(k.db, plan, [{ text: "ゴミ箱", path: null }], "/data");
  const notice = (await api("GET /api/db-backup")).body.notice;
  assert.ok(notice?.kind === "replaced");
  assert.equal(notice.backup_at, "2026-12-21T00:00:00.000Z");
  assert.deepEqual(notice.leftovers.map((l) => l.path), ["/t", "/data/kickoff.db.broken-1", null]);
  await api("POST /api/db-backup/dismiss");
  assert.deepEqual((await api("GET /api/db-backup")).body, { notice: null });
});

test("新しく始めたあとの知らせ: 戻した控えはなく、よけたフォルダの場所を出す", async () => {
  const { api, k } = setup({ features: ["dbBackup"] });
  rememberReplaced(k.db, { kind: "fresh", backupAt: null, undoDb: [], undoFolders: [["trash-kept-1", "trash"], ["file-snapshots-kept-1/9", "file-snapshots/9"]] }, [], "/data");
  const notice = (await api("GET /api/db-backup")).body.notice;
  assert.ok(notice?.kind === "replaced");
  assert.deepEqual([notice.backup_at, notice.leftovers.map((l) => l.path)], [null, ["/data/trash-kept-1"]]);
});
