// API のテスト: DB の控えの知らせ（取る・見つける・閉じるの中身は keeper.test.ts）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { writeRestorePlan } from "@/foundation/core/db/restore";
import { forgetLeftovers, rememberReplaced } from "./replaced";

test("控えを取らない起動（メモリの DB）では、知らせはなく、閉じても何も起きない", async () => {
  const { api } = setup({ features: ["dbBackup"] });
  assert.deepEqual((await api("GET /api/db-backup")).body, { notice: null });
  assert.equal((await api("POST /api/db-backup/dismiss")).status, 204);
});

test("控えに戻したあとの知らせ: 閉じるまで残り、あとの起動で済んだ直しの分も足す", async () => {
  const { api, k } = setup({ features: ["dbBackup"] });
  const plan = { id: "1", kind: "restore" as const, backupAt: Date.UTC(2026, 11, 21), undoDb: [["kickoff.db.broken-1", "kickoff.db"] as const], undoFolders: [] };
  rememberReplaced(k.db, plan, [{ text: "タスク", path: "/t" }], "/data");
  rememberReplaced(k.db, plan, [{ text: "ゴミ箱", path: null }], "/data");
  const notice = (await api("GET /api/db-backup")).body.notice;
  assert.ok(notice?.kind === "replaced");
  assert.equal(notice.backup_at, "2026-12-21T00:00:00.000Z");
  assert.deepEqual(notice.leftovers.map((l) => l.path), ["/t", "/data/kickoff.db.broken-1", null]);
  await api("POST /api/db-backup/dismiss");
  assert.deepEqual((await api("GET /api/db-backup")).body, { notice: null });
  // 閉じたあとは、同じものが届いても出さず、新しく残したものがあれば、その分だけを出す
  rememberReplaced(k.db, plan, [{ text: "ゴミ箱", path: null }], "/data");
  assert.deepEqual((await api("GET /api/db-backup")).body, { notice: null });
  rememberReplaced(k.db, plan, [{ text: "録音", path: "/r" }], "/data");
  const more = (await api("GET /api/db-backup")).body.notice;
  assert.deepEqual(more?.kind === "replaced" && more.leftovers.map((l) => l.path), ["/r"]);
});

test("控えに前の知らせが入っていても、今回の入れ替えの日付と場所を出す", async () => {
  const { api, k } = setup({ features: ["dbBackup"] });
  const planOf = (id: string, day: number) => ({ id, kind: "restore" as const, backupAt: Date.UTC(2026, 11, day), undoDb: [[`kickoff.db.broken-${id}`, "kickoff.db"] as const], undoFolders: [] });
  rememberReplaced(k.db, planOf("1", 21), [], "/data");
  rememberReplaced(k.db, planOf("2", 30), [], "/data");
  const notice = (await api("GET /api/db-backup")).body.notice;
  assert.ok(notice?.kind === "replaced");
  assert.deepEqual([notice.backup_at, notice.leftovers.map((l) => l.path)], ["2026-12-30T00:00:00.000Z", ["/data/kickoff.db.broken-2"]]);
});

test("新しく始めたあとの知らせ: 戻した控えはなく、よけたフォルダの場所を出す", async () => {
  const { api, k } = setup({ features: ["dbBackup"] });
  rememberReplaced(k.db, { id: "1", kind: "fresh", backupAt: null, undoDb: [], undoFolders: [["trash-kept-1", "trash"], ["file-snapshots-kept-1/9", "file-snapshots/9"]] }, [], "/data");
  const notice = (await api("GET /api/db-backup")).body.notice;
  assert.ok(notice?.kind === "replaced");
  assert.deepEqual([notice.backup_at, notice.leftovers.map((l) => l.path)], [null, ["/data/trash-kept-1"]]);
});

test("残した場所を消したら知らせから外す。閉じたあとに消しても、あとから足した分は出る", async () => {
  const { api, k } = setup({ features: ["dbBackup"] });
  const plan = { id: "1", kind: "restore" as const, backupAt: 0, undoDb: [["kickoff.db.broken-1", "kickoff.db"] as const], undoFolders: [] };
  const paths = async () => {
    const { notice } = (await api("GET /api/db-backup")).body;
    return notice?.kind === "replaced" ? notice.leftovers.map((l) => l.path) : null;
  };
  rememberReplaced(k.db, plan, [{ text: "ゴミ箱", path: "/data/trash-kept-1/a" }, { text: "そのほか", path: null }], "/data");
  assert.equal(forgetLeftovers(k.db, ["/data/trash-kept-1"]), true);
  assert.equal(forgetLeftovers(k.db, ["/data/trash-kept-1", "/data/kickoff.db.broken"]), false);
  assert.deepEqual(await paths(), [null, "/data/kickoff.db.broken-1"]);
  await api("POST /api/db-backup/dismiss");
  assert.equal(forgetLeftovers(k.db, ["/data/kickoff.db.broken-1"]), true);
  assert.equal(await paths(), null);
  rememberReplaced(k.db, plan, [{ text: "録音", path: "/r" }], "/data");
  assert.deepEqual(await paths(), ["/r"]);
});

test("戻す前のフォルダは、控えに戻したあとの直しが済むまで、ストレージから消せない（あきらめた直しは待たない）", async () => {
  const { api, k } = setup({ features: ["dbBackup"] });
  const { dataDir } = k.paths;
  const id = "20261224T213000123Z";
  fs.mkdirSync(path.join(dataDir, `uploads-kept-${id}`));
  fs.writeFileSync(path.join(dataDir, `uploads-kept-${id}`, "a"), "x");
  const plan = { id, kind: "restore" as const, moves: [], undoDb: [], undoFolders: [], backupAt: null, decidedAt: 0, pending: [] };
  const blocked = async () => (await api("GET /api/storage/kinds/:kind", { params: { kind: "replaced" } })).body.items.map((i) => i.blocked !== null);
  writeRestorePlan(dataDir, { ...plan, state: "fix", tries: 1 });
  assert.deepEqual(await blocked(), [true]);
  writeRestorePlan(dataDir, { ...plan, state: "files", tries: 100 });
  assert.deepEqual(await blocked(), [false]);
  writeRestorePlan(dataDir, null);
  assert.deepEqual(await blocked(), [false]);
});
