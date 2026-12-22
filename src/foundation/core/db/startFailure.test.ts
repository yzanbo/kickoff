// 起動できなかった原因の見分けと、戻せる控えの選び方
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { DB_BACKUPS_FOLDER, DB_FILE, openDb, type Migration } from "./db";
import { prepareRestore } from "./restore";
import { listAllBackups } from "./backup";
import { assertDatabasePresent, findUsable, startFailureOf } from "./startFailure";
import { breakHeader, clearPage, kickoffDb } from "./testing";

const NOW = Date.UTC(2026, 11, 23, 12);
const names = { newest: "kickoff-01234567-20261222T120000Z.db", older: "kickoff-89abcdef-20261221T120000Z.db", future: "kickoff-01234567-20301221T120000Z.db" };
const FOLDERS = [{ name: "trash" }];
const NEXT: Migration[] = [
  { version: 1, sql: "" },
  { version: 2, sql: "CREATE TABLE more (id INTEGER PRIMARY KEY) STRICT;" },
];

function setup(backups: (keyof typeof names)[] = ["newest", "older"]) {
  const dir = tempDir();
  const file = path.join(dir, DB_FILE);
  kickoffDb(file, "いまの DB");
  const backupOf = (key: keyof typeof names) => path.join(dir, DB_BACKUPS_FOLDER, names[key]);
  if (backups.length > 0) fs.mkdirSync(path.join(dir, DB_BACKUPS_FOLDER));
  for (const key of backups) kickoffDb(backupOf(key), key);
  /** 起こしたときの失敗（起きれば null） */
  const failure = (migrations = NEXT.slice(0, 1)) => {
    try {
      assertDatabasePresent(dir, FOLDERS, NOW);
      openDb(file, migrations).close();
      return null;
    } catch (e) {
      return startFailureOf(e, dir, migrations.length, NOW);
    }
  };
  return { dir, file, backupOf, failure };
}

test("壊れた DB: いちばん新しい、使える控えを出す（ID が違っても。先の日時のものは後ろ）", () => {
  const { file, backupOf, failure } = setup(["newest", "older", "future"]);
  assert.equal(failure(), null);
  breakHeader(file);
  assert.deepEqual([failure()?.kind, failure()?.offer], ["damaged", { name: names.newest, at: Date.UTC(2026, 11, 22, 12) }]);
  clearPage(backupOf("newest"), "notes");
  assert.equal(failure()?.offer?.name, names.older);
  breakHeader(backupOf("older"));
  assert.equal(failure()?.offer?.name, names.future);
  fs.writeFileSync(backupOf("future"), "");
  const last = failure();
  assert.deepEqual([last?.offer, last?.backupsUnusable], [null, true]);
  assert.match(last!.message, /db-backups/);
});

test("DB がない・0 バイト: 使っていた跡があれば止め、初めての起動なら何もしない", () => {
  const { dir, file, failure } = setup();
  fs.writeFileSync(file, "");
  assert.deepEqual([failure()?.kind, failure()?.offer?.name], ["missing", names.newest]);
  fs.rmSync(file);
  assert.equal(failure()?.kind, "missing");
  fs.rmSync(path.join(dir, DB_BACKUPS_FOLDER), { recursive: true });
  fs.mkdirSync(path.join(dir, "trash"));
  assert.doesNotThrow(() => assertDatabasePresent(dir, FOLDERS, NOW));
  fs.writeFileSync(path.join(dir, "trash", ".DS_Store"), "");
  assert.doesNotThrow(() => assertDatabasePresent(dir, FOLDERS, NOW));
  fs.writeFileSync(path.join(dir, "trash", "a"), "");
  assert.deepEqual([failure()?.kind, failure()?.offer, failure()?.backupsUnusable], ["missing", null, false]);
});

test("戻しても直らない失敗には控えを出さない: 新しい Kickoff の DB・版をそろえられない・使用中・空き不足・ほか", () => {
  const { dir, file, failure } = setup();
  openDb(file, NEXT).close();
  assert.deepEqual([failure()?.kind, failure()?.offer], ["newer", null]);
  const broken = [...NEXT, { version: 3, sql: "CREATE TABLE more (id INTEGER PRIMARY KEY) STRICT;" }];
  assert.deepEqual([failure(broken)?.kind, failure(broken)?.offer], ["migration", null]);
  const kinds = [{ errcode: 5 }, { errcode: 13 }, { code: "ENOSPC" }, { code: "EADDRINUSE" }].map((extra) => startFailureOf(new Error("版", { cause: Object.assign(new Error("元"), extra) }), dir, 1, NOW));
  assert.deepEqual(kinds.map((f) => [f.kind, f.offer]), [["busy", null], ["full", null], ["full", null], ["other", null]]);
});

test("控えに戻したあとの失敗: いま失敗した控えより古いものと、戻す前の DB を出す", () => {
  const { dir } = setup();
  const input = { dataDir: dir, latest: 1, freshFolders: FOLDERS };
  prepareRestore({ ...input, choice: { kind: "restore", name: names.newest }, now: NOW });
  const failure = startFailureOf(new Error("組み立てに失敗"), dir, 1, NOW);
  assert.deepEqual([failure.kind, failure.offer?.name, failure.canUndo], ["restore", names.older, true]);
  prepareRestore({ ...input, choice: { kind: "restore", name: names.older }, now: NOW + 1000 });
  const next = startFailureOf(new Error("組み立てに失敗"), dir, 1, NOW);
  assert.deepEqual([next.kind, next.offer, next.canUndo], ["restore", null, true]);
});

test("使っている間に探す控え: 別スレッドで調べても、同じ控えを選ぶ（空・ほかの版・壊れたものは飛ばす）", async () => {
  const { dir, backupOf } = setup(["newest", "older", "future"]);
  const find = (latest = 1) => findUsable(listAllBackups(dir, NOW), latest, path.join(import.meta.dirname, "backupWorker.ts"));
  assert.equal((await find())?.name, names.newest);
  clearPage(backupOf("newest"), "notes");
  assert.deepEqual(await find(), { name: names.older, at: Date.UTC(2026, 11, 21, 12) });
  assert.equal(await find(0), null);
  fs.writeFileSync(backupOf("older"), "");
  assert.equal((await find())?.name, names.future);
  // 調べても、横に書くファイルを作らない
  assert.deepEqual(fs.readdirSync(path.join(dir, DB_BACKUPS_FOLDER)).filter((name) => !name.endsWith(".db")), []);
});

test("新しく始めたあとの失敗: 控えに戻したあとの失敗と分け、どの控えも、始める前の DB も選べる", () => {
  const { dir } = setup();
  prepareRestore({ dataDir: dir, latest: 1, freshFolders: FOLDERS, choice: { kind: "fresh" }, now: NOW });
  const failure = startFailureOf(new Error("組み立てに失敗"), dir, 1, NOW);
  assert.deepEqual([failure.kind, failure.offer?.name, failure.canUndo], ["fresh", names.newest, true]);
});
