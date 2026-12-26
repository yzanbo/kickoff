// DB の空きを Mac に返す（本物のファイルの DB と、手で進める時計で）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "vitest";
import { afterTest } from "@/foundation/core/testing/afterTest";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { until } from "@/foundation/core/testing/until";
import { reclaimsIncrementally, switchToIncremental } from "./autoVacuum";
import { DB_FILE, openDb, type Migration } from "./db";
import { createReclaimer, mergeSearchIndex, type ReclaimState } from "./reclaim";

const V1: Migration = {
  version: 1,
  sql: `CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL) STRICT;
    CREATE VIRTUAL TABLE note_search USING fts5(body, content = 'notes', content_rowid = 'id', tokenize = 'trigram');
    CREATE TRIGGER notes_added AFTER INSERT ON notes BEGIN INSERT INTO note_search(rowid, body) VALUES (new.id, new.body); END;
    CREATE TRIGGER notes_gone AFTER DELETE ON notes BEGIN INSERT INTO note_search(note_search, rowid, body) VALUES ('delete', old.id, old.body); END;`,
};

const MB = 1024 * 1024;

/** 約 megabytes MB の行の入った DB */
function filled(megabytes: number) {
  const file = path.join(tempDir(), DB_FILE);
  const db = openDb(file, [V1]);
  afterTest(() => db.isOpen && db.close());
  const add = db.prepare("INSERT INTO notes (body) VALUES (?)");
  db.exec("BEGIN");
  for (let i = 0; i < megabytes * 256; i++) add.run(`${i} ${"x".repeat(4000)}`);
  db.exec("COMMIT; PRAGMA wal_checkpoint(TRUNCATE);");
  return { file, db, size: () => fs.statSync(file).size };
}

function reclaimer(db: DatabaseSync) {
  const clock = manualClock();
  const warnings: string[] = [];
  const reclaim = createReclaimer({ db, clock, warn: (message) => warnings.push(message) });
  afterTest(() => reclaim.stop());
  const seen: ReclaimState[] = [];
  reclaim.onChange(() => seen.push(reclaim.status().state));
  /** 時計を進めながら、その様子になるまで待つ（間に待つ 0ms も進める） */
  const reach = (state: ReclaimState, stepMs = 1) => until(async () => (await clock.advance(stepMs), reclaim.status().state === state), 10_000);
  return { reclaim, clock, seen, warnings, reach };
}

test("新しい DB は、初めから空きを少しずつ返せる。4 MB 以上の空きだけを返し、中身と検索は変わらない", async () => {
  const { db, size } = filled(24);
  assert.equal(reclaimsIncrementally(db), true);
  const before = size();
  db.exec("DELETE FROM notes WHERE id > 1024");
  const { reclaim, seen, reach } = reclaimer(db);
  reclaim.addShrinkStep(() => mergeSearchIndex(db, "note_search"));
  assert.ok(reclaim.status().freeBytes > 10 * MB);
  assert.equal(reclaim.status().state, "queued");
  reclaim.request();
  await reach("idle");
  assert.ok(seen.includes("running"));
  assert.ok(size() < before - 15 * MB, `${before} → ${size()}`);
  assert.ok(reclaim.status().freeBytes < 4 * MB);
  assert.equal(db.prepare("PRAGMA quick_check").get()?.quick_check, "ok");
  db.exec("INSERT INTO note_search(note_search) VALUES ('integrity-check')");
  assert.equal(db.prepare("SELECT count(*) AS n FROM notes").get()?.n, 1024);
});

test("4 MB より少ない空きは、返さずに次の記録に使う", async () => {
  const { db, size } = filled(6);
  db.exec("DELETE FROM notes WHERE id > 1300; PRAGMA wal_checkpoint(TRUNCATE);");
  const before = size();
  const { reclaim, seen } = reclaimer(db);
  assert.ok(reclaim.status().freeBytes > 0);
  reclaim.request();
  await reclaim.settled();
  assert.deepEqual(seen, []);
  assert.equal(size(), before);
});

test("ほかの接続が読んでいる間は待ち、読み終えたら続きを返す", async () => {
  const { file, db, size } = filled(16);
  const before = size();
  db.exec("DELETE FROM notes WHERE id > 512");
  const reader = new DatabaseSync(file, { readOnly: true });
  afterTest(() => reader.isOpen && reader.close());
  reader.exec("BEGIN");
  reader.prepare("SELECT count(*) FROM notes").get();
  const { reclaim, reach, warnings } = reclaimer(db);
  reclaim.request();
  await reach("waiting");
  assert.ok(size() >= before);
  reader.close();
  await reach("idle", 1000);
  assert.ok(size() < before - 8 * MB);
  assert.deepEqual(warnings, []);
});

test("止める理由がある間は始めず、なくなったあとの頼みで返す。始めた少しあとにも自分で 1 回見る", async () => {
  const { db } = filled(12);
  db.exec("DELETE FROM notes WHERE id > 512");
  const { reclaim, clock, reach } = reclaimer(db);
  let damaged = true;
  reclaim.addHold(() => damaged);
  const free = reclaim.status().freeBytes;
  reclaim.start();
  await clock.advance(60_000);
  await reclaim.settled();
  assert.deepEqual(reclaim.status(), { state: "held", freeBytes: free });
  damaged = false;
  reclaim.request();
  await reach("idle");
  assert.ok(reclaim.status().freeBytes < 4 * MB);
});

test("前からの DB: 開いたときに 1 回だけ詰め直して切り替え、中身と版は変わらない", () => {
  const file = path.join(tempDir(), DB_FILE);
  openDb(file, [V1]).close();
  const old = new DatabaseSync(file);
  old.exec("INSERT INTO notes (body) VALUES ('残す'); PRAGMA auto_vacuum = NONE; VACUUM;");
  assert.equal(reclaimsIncrementally(old), false);
  old.close();
  let compacted = 0;
  const open = () => openDb(file, [V1], undefined, () => compacted++);
  const db = open();
  assert.equal(compacted, 1);
  assert.equal(reclaimsIncrementally(db), true);
  assert.equal(db.prepare("PRAGMA journal_mode").get()?.journal_mode, "wal");
  assert.equal(db.prepare("SELECT body FROM notes").get()?.body, "残す");
  db.close();
  open().close();
  assert.equal(compacted, 1);
});

test("ディスクの空きが足りなければ、詰め直しを見送って開く。空きは返せないと答える", () => {
  const file = path.join(tempDir(), DB_FILE);
  const db = new DatabaseSync(file);
  afterTest(() => db.close());
  db.exec("CREATE TABLE a (x INTEGER) STRICT;");
  switchToIncremental(db, () => assert.fail("始めない"), () => 0);
  assert.equal(reclaimsIncrementally(db), false);
  const { reclaim } = reclaimer(db);
  reclaim.request();
  assert.equal(reclaim.status().state, "no_space");
  // 空きはあるのに詰め直しに失敗したなら、空きのせいにしない
  switchToIncremental(db, () => { throw new Error("失敗"); }, () => Number.MAX_SAFE_INTEGER);
  assert.equal(reclaim.status().state, "unsupported");
  switchToIncremental(db, () => {}, () => Number.MAX_SAFE_INTEGER);
  assert.equal(reclaimsIncrementally(db), true);
});
