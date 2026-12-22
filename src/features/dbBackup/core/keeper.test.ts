// 控えを取る間隔（時計は手で進め、写すのは本物の別スレッド）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "vitest";
import { listBackups } from "@/foundation/core/db/backup";
import { Bus } from "@/foundation/core/bus";
import { DB_BACKUPS_FOLDER, DB_FILE } from "@/foundation/core/db/db";
import { clearPage, sampleDb } from "@/foundation/core/db/testing";
import { afterTest } from "@/foundation/core/testing/afterTest";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { until } from "@/foundation/core/testing/until";
import { BackupKeeper } from "./keeper";

const WORKER = path.join(import.meta.dirname, "../../../foundation/core/db/backupWorker.ts");
const ID = "0123456789abcdef";
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

function setup({ broken = false } = {}) {
  const dataDir = tempDir();
  const file = path.join(dataDir, DB_FILE);
  const sample = sampleDb(file);
  sample.exec("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT");
  sample.close();
  if (broken) clearPage(file, "notes");
  const db = new DatabaseSync(file);
  const clock = manualClock();
  const logs: string[] = [];
  const add = (message: string) => void logs.push(message);
  const bus = new Bus();
  const events: string[] = [];
  bus.subscribe((e) => events.push(e.type));
  /** 起動する（前の keeper を止めてから呼べば、起動し直し） */
  const open = () => {
    const keeper = new BackupKeeper({ db, bus, clock, log: { info: add, warn: add, error: add }, paths: { dataDir, databaseId: ID } }, { file, workerFile: WORKER });
    afterTest(() => keeper.stop());
    keeper.start();
    return keeper;
  };
  afterTest(() => db.close());
  const keeper = open();
  const count = () => listBackups(dataDir, ID, clock.now()).length;
  return { dataDir, clock, keeper, logs, count, events, open };
}

test("起動して 1 分後に取り、次は 20 時間たってから取る", async () => {
  const { clock, count } = setup();
  await clock.advance(MINUTE - 1);
  assert.equal(count(), 0);
  await clock.advance(1);
  await until(() => count() === 1);
  await clock.advance(19 * HOUR);
  assert.equal(count(), 1);
  await clock.advance(2 * HOUR);
  await until(() => count() === 2);
});

test("取れなければ 1 時間後にまた試す", async () => {
  const { dataDir, clock, count, logs } = setup();
  // 控えのフォルダを作れないようにする
  const folder = path.join(dataDir, DB_BACKUPS_FOLDER);
  fs.writeFileSync(folder, "");
  await clock.advance(MINUTE);
  await until(() => logs.length === 1);
  assert.match(logs[0] ?? "", /取れませんでした/);
  fs.renameSync(folder, `${folder}.x`);
  await clock.advance(HOUR);
  await until(() => count() === 1);
});

test("壊れているのを見つけたら、次に調べるのは 20 時間後", async () => {
  const { clock, count, logs } = setup({ broken: true });
  await clock.advance(MINUTE);
  await until(() => logs.length === 1);
  assert.match(logs[0] ?? "", /壊れています/);
  await clock.advance(19 * HOUR);
  assert.equal(logs.length, 1);
  await clock.advance(2 * HOUR);
  await until(() => logs.length === 2);
  assert.equal(count(), 0);
});

test("取っている途中で止めたら、別スレッドが終わるまで待ち、控えも失敗の記録も残さない", async () => {
  const { clock, keeper, count, logs } = setup();
  await clock.advance(MINUTE);
  await keeper.stop();
  assert.equal(count(), 0);
  assert.deepEqual(logs, []);
  await clock.advance(48 * HOUR);
  assert.equal(count(), 0);
});

test("壊れているのを知らせる: 閉じると 1 日出さず、起動し直しても続き、直っていなければまた出す", async () => {
  const { clock, keeper, events, logs, open } = setup({ broken: true });
  assert.equal(keeper.notice(), null);
  await clock.advance(MINUTE);
  await until(() => events.length === 1);
  assert.deepEqual(events, ["db_backup"]);
  assert.equal(keeper.notice()?.kind, "damaged");
  keeper.dismiss();
  assert.equal(events.length, 2);
  assert.equal(keeper.notice(), null);
  // 20 時間後にまた見つけても、閉じてから 1 日は出さない
  await clock.advance(21 * HOUR);
  await until(() => logs.length === 2);
  assert.equal(keeper.notice(), null);
  await keeper.stop();
  const next = open();
  assert.equal(next.notice(), null);
  await clock.advance(4 * HOUR);
  await until(() => events.length === 3);
  assert.equal(next.notice()?.kind, "damaged");
});
