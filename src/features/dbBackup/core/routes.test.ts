// API のテスト: DB の控えの知らせ（取る・見つける・閉じるの中身は keeper.test.ts）
import assert from "node:assert/strict";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";

test("控えを取らない起動（メモリの DB）では、知らせはなく、閉じても何も起きない", async () => {
  const { api } = setup({ features: ["dbBackup"] });
  assert.deepEqual((await api("GET /api/db-backup")).body, { notice: null });
  assert.equal((await api("POST /api/db-backup/dismiss")).status, 204);
});
