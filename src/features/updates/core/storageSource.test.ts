// 画面と更新のキャッシュを消す: 更新のファイルは、使っている間と、メインに聞けないときは消さない
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import type { UpdatesHost } from "@shared/updates/types";
import { updatesStorageSource } from "./storageSource";

function open(host: Partial<UpdatesHost> | null) {
  const updaterCache = path.join(tempDir(), "kickoff-updater");
  fs.mkdirSync(updaterCache);
  const source = updatesStorageSource(tempDir(), updaterCache, host && { clearPageCache: async () => {}, filesHeld: async () => null, ...host });
  const remove = (id: string) => source.remove!(id, "purge", { seen: null, options: [], onTrashed: () => {}, onPurging: () => {} });
  return { updaterCache, remove };
}

test("更新を待っている・様子を聞けない・メインのない起動では残し、使っていなければフォルダごと消す", async () => {
  const kept = [open({ filesHeld: async () => "待っている" }), open({ filesHeld: () => Promise.reject(new Error("答えない")) }), open(null)];
  for (const t of kept) {
    assert.equal((await t.remove("updater")).kind, "kept");
    assert.ok(fs.existsSync(t.updaterCache));
  }
  const t = open({});
  assert.deepEqual(await t.remove("updater"), { kind: "purged" });
  assert.equal(fs.existsSync(t.updaterCache), false);
});

test("画面のキャッシュは、フォルダに触らずメインに頼んで消す", async () => {
  let cleared = 0;
  assert.deepEqual(await open({ clearPageCache: async () => void cleared++ }).remove("page"), { kind: "purged" });
  assert.equal(cleared, 1);
  assert.equal((await open(null).remove("page")).kind, "kept");
});
