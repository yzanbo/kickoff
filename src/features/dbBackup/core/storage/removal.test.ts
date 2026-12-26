// 控えの類いを消す: 消せない間は残す・同じときに残したものをまとめて消す・まだ要る控えは残す
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { DB_BACKUPS_FOLDER } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import type { StorageSource } from "@/features/storage/core/index";
import type { BackupRemovalDeps } from "./removal";
import { registerBackupStorage } from "./storageSource";

const OWN = "0123456789abcdef";
const NOW = Date.UTC(2026, 11, 26);
const ASIDE = "20261224T213000123Z";
const COPY = "kickoff.db.before-update";

function open(files: string[], more: Partial<BackupRemovalDeps> = {}) {
  const dataDir = tempDir();
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(dataDir, file)), { recursive: true });
    fs.writeFileSync(path.join(dataDir, file), "x");
  }
  const sources: StorageSource[] = [];
  const forgotten: string[] = [];
  registerBackupStorage(
    { register: (s) => void sources.push(s) },
    {
      dataDir,
      databaseId: OWN,
      now: () => NOW,
      trashDirs: () => [path.join(dataDir, "trash")],
      fixing: () => null,
      replacedId: () => null,
      neededMoveBackups: () => [],
      forget: (roots) => void forgotten.push(...roots.map((r) => path.relative(dataDir, r))),
      ...more,
    },
  );
  const of = (id: string) => sources.find((s) => s.id === id)!;
  return {
    dataDir,
    forgotten,
    rows: async (id: string) => (await of(id).list!({})).items,
    notes: async (id: string, ids: string[]) => (await of(id).check!(ids, {})).notes.map((n) => n.text),
    remove: (id: string, item: string) => of(id).remove!(item, "purge", { seen: null, options: [], onTrashed: () => {}, onPurging: () => {} }),
    left: () => (fs.readdirSync(dataDir, { recursive: true }) as string[]).filter((f) => fs.statSync(path.join(dataDir, f)).isFile()).toSorted(),
  };
}
const daily = (at: number) => path.join(DB_BACKUPS_FOLDER, `kickoff-${OWN.slice(0, 8)}-${new Date(at).toISOString().replace(/[-:]|\.\d+/g, "")}.db`);
const HOUR = 60 * 60 * 1000;
/** 写しを作った時刻 */
const madeAt = (dataDir: string, at: number) => fs.utimesSync(path.join(dataDir, COPY), at / 1000, at / 1000);

test("更新前の写しは、更新のあとの毎日の控えができるまで消せない（いまより先の日時の控えは数えない）。書きかけの写しは消せる", async () => {
  const t = open([COPY, `${COPY}.tmp`, daily(NOW - 9 * HOUR), daily(NOW + 9 * HOUR)]);
  madeAt(t.dataDir, NOW - 5 * HOUR);
  assert.deepEqual((await t.rows("dbBackup.update")).map((r) => r.blocked !== null), [true, false]);
  assert.match(JSON.stringify(await t.remove("dbBackup.update", COPY)), /毎日の控えがまだない/);
  assert.deepEqual(await t.remove("dbBackup.update", `${COPY}.tmp`), { kind: "purged" });
  fs.writeFileSync(path.join(t.dataDir, daily(NOW - 2 * HOUR)), "x");
  assert.deepEqual(await t.remove("dbBackup.update", COPY), { kind: "purged" });
  assert.deepEqual(await t.remove("dbBackup.update", COPY), { kind: "gone" });
  assert.equal(t.left().length, 3, "毎日の控えは残る");
});

test("更新前の写しの確かめ: 写したあとで控えに戻していれば、いまのデータにない会話があることを足す", async () => {
  const [before, after] = [open([COPY]), open([COPY], { replacedId: () => ASIDE })];
  for (const t of [before, after]) madeAt(t.dataDir, Date.UTC(2026, 11, 20));
  assert.equal((await before.notes("dbBackup.update", [COPY])).length, 1);
  assert.match((await after.notes("dbBackup.update", [COPY]))[1]!, /いまのデータにない会話/);
  madeAt(after.dataDir, NOW);
  assert.equal((await after.notes("dbBackup.update", [COPY])).length, 1);
});

const ASIDE_FILES = [`kickoff.db.broken-${ASIDE}`, `kickoff.db.broken-${ASIDE}-wal`, `uploads-kept-${ASIDE}/a`, `trash/kept-${ASIDE}/b`];

test("同じときに残したものをまとめて消し、消した場所を知らせから外す。ほかのときのもの・ふつうのゴミ箱には触らない", async () => {
  const other = "kickoff.db.broken-20261201T000000000Z";
  const t = open([...ASIDE_FILES, other, "trash/x/item/y"]);
  assert.equal((await t.notes("dbBackup.replaced", [ASIDE])).length, 2);
  assert.deepEqual(await t.remove("dbBackup.replaced", ASIDE), { kind: "purged" });
  assert.deepEqual(t.left(), [other, "trash/x/item/y"].toSorted());
  assert.deepEqual(t.forgotten.toSorted(), [`kickoff.db.broken-${ASIDE}`, `kickoff.db.broken-${ASIDE}-wal`, `trash/kept-${ASIDE}`, `uploads-kept-${ASIDE}`]);
});

test("戻したあとの直しが済んでいない間は、直しが触るフォルダだけを残す（データベースは消せる。フォルダだけの件は選べない）", async () => {
  const t = open(ASIDE_FILES, { fixing: () => ASIDE });
  const [row] = await t.rows("dbBackup.replaced");
  assert.equal(row!.blocked, null);
  assert.match(row!.facts.join(), /直しが済むまで消せません/);
  const first = await t.remove("dbBackup.replaced", ASIDE);
  assert.equal(first.kind === "purged" && first.note !== undefined, true);
  assert.deepEqual(t.left(), [`trash/kept-${ASIDE}/b`, `uploads-kept-${ASIDE}/a`]);
  assert.match((await t.rows("dbBackup.replaced"))[0]!.blocked ?? "", /直しが済むまで消せません/);
  assert.equal((await t.remove("dbBackup.replaced", ASIDE)).kind, "kept");
});

test("戻した控えの写しと、前のデータベースの毎日の控えは、別々に消せる", async () => {
  const former = path.join(DB_BACKUPS_FOLDER, "kickoff-fedcba98-20261201T000000Z.db");
  const t = open([`${COPY}-restored`, former, daily(NOW - HOUR)]);
  assert.deepEqual((await t.notes("dbBackup.replaced", ["former-backups"])), ["前のデータベースに戻せなくなります。"]);
  assert.deepEqual(await t.remove("dbBackup.replaced", "former-backups"), { kind: "purged" });
  assert.deepEqual(t.left(), [daily(NOW - HOUR), `${COPY}-restored`].toSorted());
  assert.deepEqual(await t.remove("dbBackup.replaced", "restored-copy"), { kind: "purged" });
  assert.deepEqual(t.left(), [daily(NOW - HOUR)]);
});

test("引っ越しの控えは、まだ要る回の分と進みの記録を残して消す。どれが要るか分からなければ消さない", async () => {
  const files = ["folder-move/record.json", "folder-move/backups/a/kickoff.db", "folder-move/backups/b/kickoff.db"];
  const t = open(files, { neededMoveBackups: () => ["/別の書き方/folder-move/backups/b"] });
  assert.equal((await t.rows("dbBackup.folderMove"))[0]!.blocked, null);
  assert.match(JSON.stringify(await t.remove("dbBackup.folderMove", "all")), /1 回分は、引っ越しが済むまで消せません/);
  assert.deepEqual(t.left(), [files[2], files[0]]);
  assert.equal((await t.remove("dbBackup.folderMove", "all")).kind, "kept");
  const unknown = open(files, { neededMoveBackups: () => "all" });
  assert.equal((await unknown.remove("dbBackup.folderMove", "all")).kind, "kept");
  assert.equal(unknown.left().length, 3);
});
