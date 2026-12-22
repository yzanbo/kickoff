// DB の控え（本物の別スレッドで、小さな DB を写す）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "vitest";
import { afterTest } from "@/foundation/core/testing/afterTest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { lastBackupAt, listBackups, takeBackup } from "./backup";
import { DB_BACKUPS_FOLDER, DB_FILE } from "./db";
import { breakIndexCount, breakSearch, clearPage, sampleDb } from "./testing";

const WORKER = path.join(import.meta.dirname, "backupWorker.ts");
const ID = "0123456789abcdef";
const DAY = 24 * 60 * 60 * 1000;
const NOON = Date.UTC(2026, 11, 23, 12);

function setup() {
  const dataDir = tempDir();
  const file = path.join(dataDir, DB_FILE);
  const db = sampleDb(file);
  afterTest(() => { if (db.isOpen) db.close(); });
  const take = (now = NOON, databaseId = ID) => takeBackup({ dataDir, file, db, databaseId, now, workerFile: WORKER, signal: new AbortController().signal });
  const names = () => fs.readdirSync(path.join(dataDir, DB_BACKUPS_FOLDER)).sort();
  return { dataDir, file, db, take, names };
}

const nameAt = (stamp: string, id = "01234567") => `kickoff-${id}-${stamp}Z.db`;

test("控えを取る: まだファイルに移していない変更も入り、書きかけは残らない", async () => {
  const { db, take, names } = setup();
  db.exec("INSERT INTO notes (body) VALUES ('控えの直前の変更')");
  const result = await take();
  assert.equal(result.kind, "taken");
  assert.deepEqual(names(), [nameAt("20261223T120000")]);
  const copy = new DatabaseSync(result.kind === "taken" ? result.file : "", { readOnly: true });
  afterTest(() => copy.close());
  assert.equal(copy.prepare("SELECT count(*) AS n FROM notes WHERE body = '控えの直前の変更'").get()?.n, 1);
});

test("新しいほうから 3 つ残す。database_id の違う控え・関係のないファイルには触らない", async () => {
  const { dataDir, take, names } = setup();
  await take(NOON, "ffffffffffff");
  fs.writeFileSync(path.join(dataDir, DB_BACKUPS_FOLDER, "メモ.txt"), "x");
  for (let day = 1; day <= 5; day++) assert.equal((await take(NOON + day * DAY)).kind, "taken");
  assert.deepEqual(names(), [nameAt("20261226T120000"), nameAt("20261227T120000"), nameAt("20261228T120000"), nameAt("20261223T120000", "ffffffff"), "メモ.txt"]);
  assert.equal(lastBackupAt(dataDir, ID, NOON + 5 * DAY), NOON + 5 * DAY);
});

test("いまより先の日時の控え: 間隔には数えず、いちばん古いとみなして先に消す", async () => {
  const { dataDir, take, names } = setup();
  for (const now of [NOON + 400 * DAY, NOON, NOON + DAY]) await take(now);
  assert.equal(lastBackupAt(dataDir, ID, NOON + 2 * DAY), NOON + DAY);
  assert.deepEqual(listBackups(dataDir, ID, NOON + 2 * DAY).map((b) => b.at), [NOON + DAY, NOON, NOON + 400 * DAY]);
  await take(NOON + 2 * DAY);
  assert.deepEqual(names(), ["20261223", "20261224", "20261225"].map((d) => nameAt(`${d}T120000`)));
});

test("検索の索引だけが壊れていれば、作り直してから控えにする", async () => {
  const { db, take, names } = setup();
  breakSearch(db);
  assert.equal((await take()).kind, "taken");
  // メモ 7・70〜79
  assert.equal(db.prepare(`SELECT count(*) AS n FROM note_search WHERE note_search MATCH '"メモ 7"'`).get()?.n, 11);
  assert.equal(names().length, 1);
});

test("行の数の合わない索引: 作り直してから控えにする", async () => {
  const { dataDir, file, db } = setup();
  db.close();
  breakIndexCount(file);
  const reopened = new DatabaseSync(file);
  afterTest(() => reopened.close());
  const result = await takeBackup({ dataDir, file, db: reopened, databaseId: ID, now: NOON, workerFile: WORKER, signal: new AbortController().signal });
  assert.equal(result.kind, "taken");
});

test("表が壊れていれば、控えにせず、前の控えを残す", async () => {
  const { dataDir, file, db, take, names } = setup();
  for (let day = 0; day < 3; day++) await take(NOON + day * DAY);
  const before = names();
  db.close();
  clearPage(file, "notes");
  const broken = new DatabaseSync(file);
  afterTest(() => broken.close());
  const result = await takeBackup({ dataDir, file, db: broken, databaseId: ID, now: NOON + 3 * DAY, workerFile: WORKER, signal: new AbortController().signal });
  assert.equal(result.kind, "damaged");
  assert.deepEqual(names(), before);
});

test("取れなかっただけ（DB を開けない・別スレッドを起こせない・止めた）なら、壊れているとは言わない。前の書きかけは消す", async () => {
  const { dataDir, file, db, names } = setup();
  const job = { dataDir, file, db, databaseId: ID, now: NOON, workerFile: WORKER, signal: new AbortController().signal };
  fs.mkdirSync(path.join(dataDir, DB_BACKUPS_FOLDER));
  fs.writeFileSync(path.join(dataDir, DB_BACKUPS_FOLDER, `${nameAt("20261201T000000")}.tmp`), "途中");
  assert.equal((await takeBackup({ ...job, file: path.join(dataDir, "ない.db") })).kind, "failed");
  assert.equal((await takeBackup({ ...job, workerFile: path.join(dataDir, "ない.ts") })).kind, "failed");
  assert.equal((await takeBackup({ ...job, signal: AbortSignal.abort() })).kind, "failed");
  assert.deepEqual(names(), []);
});
