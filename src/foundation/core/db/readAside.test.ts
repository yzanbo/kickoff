import assert from "node:assert/strict";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "vitest";
import { afterTest } from "@/foundation/core/testing/afterTest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { createAsideReader } from "./readAside";

const WORKER = path.join(import.meta.dirname, "readWorker.ts");

function opened() {
  const db = new DatabaseSync(path.join(tempDir(), "a.db"));
  afterTest(() => db.close());
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE t (a INTEGER, b TEXT) STRICT; INSERT INTO t VALUES (1, 'x'), (2, 'y')");
  return db;
}

test("別スレッドの読み取り専用の接続で読む。書く SQL は断る", async () => {
  const read = createAsideReader(opened(), WORKER);
  const { signal } = new AbortController();
  assert.deepEqual(await read("SELECT a, b FROM t ORDER BY a", signal), [{ a: 1, b: "x" }, { a: 2, b: "y" }]);
  await assert.rejects(read("DELETE FROM t", signal), /readonly/);
});

test("止めたら、読んでいる途中でも失敗で終わる", async () => {
  const stop = new AbortController();
  const reading = createAsideReader(opened(), WORKER)("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT count(*) FROM n", stop.signal);
  const failed = assert.rejects(reading, /途中で終わりました/);
  stop.abort();
  await failed;
  await assert.rejects(createAsideReader(opened(), WORKER)("SELECT 1", stop.signal));
});
