// 壊した DB から、控えに戻して起動し直す（本物の起動の入口を、偽の外の世界で通す）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { DB_BACKUPS_FOLDER, DB_FILE, DB_RESTORE_FILE, openDb } from "@/foundation/core/db/db";
import { readRestorePlan, writeRestorePlan, type RestoreChoice } from "@/foundation/core/db/restore";
import { StartError } from "@/foundation/core/db/startFailure";
import { breakHeader } from "@/foundation/core/db/testing";
import { afterTest } from "@/foundation/core/testing/afterTest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";
import { startCore } from "./startCore";
import { testEnv, testFakes, testPlatform } from "./testing/testEnv";
import type { Core } from "./types";

const NEWER = "kickoff-01234567-20261222T120000Z.db";
const OLDER = "kickoff-01234567-20261221T120000Z.db";

/** 起動して作ったチャットの入った DB・その控え 2 つ・ゴミ箱と添付のファイルのある保存先 */
async function setup() {
  const dataDir = tempDir();
  const fakes = testFakes(dataDir);
  const file = path.join(dataDir, DB_FILE);
  const running = new Set<Core>();
  afterTest(async () => void (await Promise.all([...running].map((core) => core.close()))));
  const start = async (choice: RestoreChoice | null = null) => {
    const core = await startCore({ dataDir, port: 0, platform: testPlatform(fakes), platformParts: testEnv(fakes).platformParts, choice }, (opts) => testEnv(fakes, { recoveredReason: opts.recoveredReason }));
    running.add(core);
    return { mark: core.databaseMark, close: async () => (running.delete(core), core.close()) };
  };
  const failure = async (choice: RestoreChoice | null = null) => {
    try {
      await start(choice);
    } catch (e) {
      assert.ok(e instanceof StartError);
      return e.failure;
    }
    return assert.fail("起動できてしまった");
  };
  const onDb = <T>(at: string, work: (db: ReturnType<typeof openDb>) => T): T => {
    const db = openDb(at, MIGRATIONS);
    try {
      return work(db);
    } finally {
      db.close();
    }
  };
  const query = <T>(sql: string): T[] => onDb(file, (db) => db.prepare(sql).all() as T[]);
  const titles = () => query<{ title: string }>("SELECT title FROM chats ORDER BY id").map((r) => r.title);
  const add = (title: string) =>
    onDb(file, (db) => {
      db.exec("INSERT OR IGNORE INTO projects (id, name, repo_path) VALUES (1, 'p', '/tmp/kickoff-no-such-repo')");
      db.prepare("INSERT INTO chats (project_id, title, provider, permission_mode, status) VALUES (1, ?, 'claude', 'default', 'running')").run(title);
    });
  const backupFile = (name: string) => path.join(dataDir, DB_BACKUPS_FOLDER, name);
  const backup = (name: string) => {
    fs.mkdirSync(path.join(dataDir, DB_BACKUPS_FOLDER), { recursive: true });
    fs.copyFileSync(file, backupFile(name));
  };
  const put = (name: string, text: string) => {
    fs.mkdirSync(path.dirname(path.join(dataDir, name)), { recursive: true });
    fs.writeFileSync(path.join(dataDir, name), text);
  };
  await (await start()).close();
  add("古い控えのチャット");
  backup(OLDER);
  add("新しい控えのチャット");
  backup(NEWER);
  add("控えのあとのチャット");
  put("trash/1-x/a.txt", "ゴミ箱");
  put("uploads/a.png", "添付");
  return { dataDir, file, start, failure, titles, query, onDb, backupFile, names: () => fs.readdirSync(dataDir) };
}

test("壊れた DB: 控えに戻すと起動でき、直しが済み、壊れた DB は別の名前で残る。もう一度起動しても控えのまま", async () => {
  const t = await setup();
  breakHeader(t.file);
  const failure = await t.failure();
  assert.deepEqual([failure.kind, failure.offer?.name], ["damaged", NEWER]);
  const restored = await t.start({ kind: "restore", name: NEWER });
  assert.ok(restored.mark);
  await restored.close();
  assert.deepEqual(t.titles(), ["古い控えのチャット", "新しい控えのチャット"]);
  assert.match(t.query<{ error: string }>("SELECT error FROM chats LIMIT 1")[0].error, /控えに戻した/);
  assert.ok(t.query<{ seq: number }>("SELECT seq FROM sqlite_sequence WHERE name = 'chats'")[0].seq > 1e12);
  assert.ok(t.names().some((n) => n.startsWith(`${DB_FILE}.broken-`)));
  assert.equal(fs.existsSync(path.join(t.dataDir, DB_RESTORE_FILE)), false);
  assert.match(t.query<{ value: string }>("SELECT value FROM meta WHERE key = 'db_replaced'")[0].value, /"backup_at":"2026-12-22T12:00:00.000Z".*kickoff\.db\.broken-/);
  const again = await t.start();
  assert.equal(again.mark, restored.mark);
  await again.close();
  assert.equal(t.titles().length, 2);
});

test("DB がない: 空の DB で始めずに止まり、新しく始めるとゴミ箱と添付が別の名前で残る", async () => {
  const t = await setup();
  fs.renameSync(t.file, path.join(tempDir(), DB_FILE));
  assert.deepEqual([(await t.failure()).kind, fs.existsSync(t.file)], ["missing", false]);
  await (await t.start({ kind: "fresh" })).close();
  assert.deepEqual(t.titles(), []);
  const kept = (folder: string) => t.names().find((n) => n.startsWith(`${folder}-kept-`))!;
  assert.equal(fs.readFileSync(path.join(t.dataDir, kept("trash"), "1-x", "a.txt"), "utf8"), "ゴミ箱");
  assert.equal(fs.readFileSync(path.join(t.dataDir, kept("uploads"), "a.png"), "utf8"), "添付");
  assert.deepEqual(fs.readdirSync(path.join(t.dataDir, DB_BACKUPS_FOLDER)).sort(), [OLDER, NEWER]);
  await (await t.start()).close();
});

test("戻したあとの直しが失敗したら、開き直しても同じ選択肢が出て、1 つ前の控えで起動できる。残るのは初めの DB だけ", async () => {
  const t = await setup();
  t.onDb(t.backupFile(NEWER), (db) => db.exec("DROP TABLE chat_expiry_notices"));
  for (const choice of [{ kind: "restore", name: NEWER } as const, null]) {
    const failure = await t.failure(choice);
    assert.deepEqual([failure.kind, failure.offer?.name, failure.canUndo], ["restore", OLDER, true]);
  }
  await (await t.start({ kind: "restore", name: OLDER })).close();
  assert.deepEqual(t.titles(), ["古い控えのチャット"]);
  assert.equal(t.names().filter((n) => /\.broken-\w+$/.test(n)).length, 1);
});

test("戻したあとの直しが失敗しても、戻す前の DB で起動できる", async () => {
  const t = await setup();
  t.onDb(t.backupFile(OLDER), (db) => db.exec("DROP TABLE chat_expiry_notices"));
  assert.equal((await t.failure({ kind: "restore", name: OLDER })).kind, "restore");
  await (await t.start({ kind: "undo" })).close();
  assert.deepEqual(t.titles(), ["古い控えのチャット", "新しい控えのチャット", "控えのあとのチャット"]);
  assert.equal(t.names().some((n) => n.startsWith(`${DB_FILE}.broken-`)), false);
});

test("前に戻したときの知らせが控えに入っていても、今回の日付と、今回よけた DB の場所を知らせる", async () => {
  const t = await setup();
  await (await t.start({ kind: "restore", name: OLDER })).close();
  // 知らせを閉じないうちに取った控え
  fs.copyFileSync(t.file, t.backupFile(NEWER));
  await (await t.start({ kind: "restore", name: NEWER })).close();
  const saved = JSON.parse(t.query<{ value: string }>("SELECT value FROM meta WHERE key = 'db_replaced'")[0].value) as { backup_at: string; leftovers: { path: string | null }[] };
  assert.equal(saved.backup_at, "2026-12-22T12:00:00.000Z");
  const aside = saved.leftovers.flatMap((l) => (l.path?.includes(".broken-") ? [l.path] : []));
  assert.equal(aside.length, 1);
  // 1 回目によけたものではない
  assert.equal(aside[0], t.names().filter((n) => /\.broken-\w+$/.test(n)).sort().map((n) => path.join(t.dataDir, n)).at(-1));
});

test("ファイルの直しが残ったまま、もう一度別の控えに戻せる。途中で止まり続けたら、飛ばして起動する", async () => {
  const t = await setup();
  const plan = () => readRestorePlan(t.dataDir);
  const trash = path.join(t.dataDir, "trash");
  fs.chmodSync(trash, 0o000);
  afterTest(() => fs.chmodSync(trash, 0o700));
  await (await t.start({ kind: "restore", name: NEWER })).close();
  assert.deepEqual([plan()?.state, plan()?.pending, plan()?.tries], ["files", ["trash"], 0]);
  await (await t.start({ kind: "restore", name: OLDER })).close();
  assert.deepEqual([t.titles(), plan()?.pending], [["古い控えのチャット"], ["trash"]]);
  // 直しを始めたまま、何も返さずに 3 回落ちた
  writeRestorePlan(t.dataDir, { ...plan()!, tries: 3 });
  fs.chmodSync(trash, 0o700);
  for (let i = 0; i < 2; i++) await (await t.start()).close();
  assert.deepEqual([plan()?.pending, fs.existsSync(path.join(trash, "1-x", "a.txt"))], [["trash"], true]);
  assert.match(t.query<{ value: string }>("SELECT value FROM meta WHERE key = 'db_replaced'")[0].value, /飛ばして起動しました/);
});
