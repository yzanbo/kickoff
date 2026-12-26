// 控えの類いの分け方: いまのデータベースの控え・更新前の写し・同じときによけたものを 1 件に・引っ越しの控え
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { DB_BACKUPS_FOLDER } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import type { StorageSource } from "@/features/storage/core/index";
import { asideTimeOf } from "./places";
import type { BackupRemovalDeps } from "./removal";
import { registerBackupStorage } from "./storageSource";

const OWN = "0123456789abcdef";
const FORMER = "fedcba9876543210";
const ASIDE = "20261224T213000123Z";

function open(files: string[]) {
  const dataDir = tempDir();
  const hiddenTrash = path.join(dataDir, "_ai-hidden/.trash");
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(dataDir, file)), { recursive: true });
    fs.writeFileSync(path.join(dataDir, file), "x");
  }
  const sources: StorageSource[] = [];
  const places: BackupRemovalDeps = { dataDir, databaseId: OWN, now: () => Date.UTC(2026, 11, 26), trashDirs: () => [path.join(dataDir, "trash"), hiddenTrash], fixing: () => null, replacedId: () => null, neededMoveBackups: () => [], forget: () => {} };
  registerBackupStorage({ register: (s) => void sources.push(s) }, places);
  const of = (id: string) => sources.find((s) => s.id === id)!;
  return {
    labels: async (id: string) => (await of(id).list!({})).items.map((i) => i.label),
    facts: async (id: string) => (await of(id).list!({})).items.map((i) => i.facts),
    roots: async (id: string) => ((await of(id).roots?.()) ?? []).map((p) => path.relative(dataDir, p)).toSorted(),
  };
}
const backup = (databaseId: string, day: string) => path.join(DB_BACKUPS_FOLDER, `kickoff-${databaseId.slice(0, 8)}-${day}T000000Z.db`);

test("よけたものがなければ、行も場所もない", async () => {
  const t = open([]);
  for (const id of ["dbBackup.daily", "dbBackup.update", "dbBackup.replaced", "dbBackup.folderMove"]) assert.deepEqual([await t.labels(id), await t.roots(id)], [[], []], id);
});

test("毎日の控えは、いまのデータベースのものだけ。前のデータベースの控えは「戻す前のデータベース」に 1 件で出す", async () => {
  const t = open([backup(OWN, "20261224"), backup(OWN, "20261225"), backup(FORMER, "20261201"), backup(FORMER, "20261202")]);
  assert.deepEqual(await t.roots("dbBackup.daily"), [backup(OWN, "20261224"), backup(OWN, "20261225")]);
  assert.deepEqual([await t.labels("dbBackup.replaced"), await t.facts("dbBackup.replaced")], [["前のデータベースの毎日の控え"], [["2 個"]]]);
  assert.deepEqual(await t.roots("dbBackup.replaced"), [backup(FORMER, "20261201"), backup(FORMER, "20261202")]);
});

test("更新前の写しと書きかけは別の行。引っ越しの控えは何回分あっても 1 行", async () => {
  const t = open(["kickoff.db.before-update", "kickoff.db.before-update.tmp", "folder-move/backups/a/kickoff.db", "folder-move/backups/b/kickoff.db", "folder-move/record.json"]);
  assert.deepEqual(await t.labels("dbBackup.update"), ["更新する前のデータベース", "書きかけの写し"]);
  assert.deepEqual([await t.labels("dbBackup.folderMove"), await t.facts("dbBackup.folderMove")], [["引っ越す前のデータベースとノートの文"], [["2 回分"]]]);
  assert.deepEqual(await t.roots("dbBackup.folderMove"), ["folder-move/backups/a", "folder-move/backups/b"], "進みの記録は数えない");
});

test("同じときによけたものは 1 件にまとめる（AI に見せないゴミ箱の分は、名前を出さず場所だけ足す）。戻した控えの写しは別の 1 件", async () => {
  const t = open([`kickoff.db.broken-${ASIDE}`, `kickoff.db.broken-${ASIDE}-wal`, `uploads-kept-${ASIDE}/a`, `trash-kept-${ASIDE}/a`, `_ai-hidden/.trash/kept-${ASIDE}/秘密.md`, "kickoff.db.before-update-restored", "uploads/a", "kickoff.db"]);
  assert.deepEqual(await t.labels("dbBackup.replaced"), ["入れ替える前のデータベースと、ゴミ箱・添付などのファイル", "戻した控えの、新しい形にそろえる前の写し"]);
  assert.deepEqual(await t.roots("dbBackup.replaced"), [`_ai-hidden/.trash/kept-${ASIDE}`, "kickoff.db.before-update-restored", `kickoff.db.broken-${ASIDE}`, `kickoff.db.broken-${ASIDE}-wal`, `trash-kept-${ASIDE}`, `uploads-kept-${ASIDE}`]);
  assert.equal(asideTimeOf(ASIDE)?.toISOString(), "2026-12-24T21:30:00.123Z");
  assert.equal(asideTimeOf("壊れた名前"), null);
});
