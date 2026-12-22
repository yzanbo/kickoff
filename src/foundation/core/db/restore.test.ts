// DB の入れ替え（どの名前替えの前後で落ちても、次の起動で同じ所に着く）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, vi } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { DB_BACKUPS_FOLDER, DB_FILE, DB_RESTORE_FILE } from "./db";
import { givesUpFiles, prepareRestore, readRestorePlan, writeRestorePlan, type RestoreChoice } from "./restore";
import { clearPage, kickoffDb } from "./testing";

const NOON = Date.UTC(2026, 11, 23, 12);
const NEW = "kickoff-01234567-20261222T120000Z.db";
const OLD = "kickoff-01234567-20261221T120000Z.db";
const FOLDERS = [{ name: "trash" }, { name: "uploads" }, { name: "file-snapshots", keep: ["ai-config"] }];

const write = (dir: string, name: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), text);
};

/** 壊れた DB（まだ移していない書き込みもある）・控え 2 つ・DB と組のフォルダのある保存先 */
function brokenDir({ db = true } = {}): string {
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, DB_BACKUPS_FOLDER));
  kickoffDb(path.join(dir, DB_BACKUPS_FOLDER, NEW), "新しい控え");
  kickoffDb(path.join(dir, DB_BACKUPS_FOLDER, OLD), "古い控え");
  if (db) for (const part of ["", "-wal", "-shm"]) write(dir, `${DB_FILE}${part}`, `壊れた DB${part}`);
  write(dir, "trash/1/a.txt", "ゴミ箱");
  write(dir, "uploads/1.png", "添付");
  write(dir, "file-snapshots/9/x", "ファイルの控え");
  write(dir, "file-snapshots/ai-config/y", "AI の設定の写し");
  return dir;
}

/** 保存先の中身（進み具合の記録と、次の起動で消す写しは除く）。DB は中の印、ほかは文で比べる */
function contentsOf(dir: string): Record<string, string> {
  const names = (fs.readdirSync(dir, { recursive: true, withFileTypes: true }) as fs.Dirent[]).filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath, e.name)));
  return Object.fromEntries(
    names
      .filter((name) => !name.startsWith(DB_RESTORE_FILE) && !name.startsWith(`${DB_FILE}.unused-`) && name !== `${DB_FILE}.restoring`)
      .sort()
      .map((name) => [name, fs.readFileSync(path.join(dir, name)).subarray(0, 15).toString() === "SQLite format 3" ? labelOf(path.join(dir, name)) : fs.readFileSync(path.join(dir, name), "utf8")]),
  );
}

function labelOf(file: string): string {
  const copy = path.join(tempDir(), "copy.db");
  fs.copyFileSync(file, copy);
  const db = new DatabaseSync(copy);
  try {
    return String(db.prepare("SELECT value FROM meta WHERE key = 'label'").get()?.value);
  } finally {
    db.close();
  }
}

const run = (dataDir: string, choice: RestoreChoice | null, step = 0) => prepareRestore({ dataDir, choice, now: NOON + step * 1000, latest: 1, freshFolders: FOLDERS });

test("控えに戻す: いまの DB は書き込み途中のファイルごと別の名前で残り、控えの写しと入れ替わる", () => {
  const dir = brokenDir();
  const plan = run(dir, { kind: "restore", name: NEW });
  assert.deepEqual([plan?.kind, plan?.state, plan?.backupAt, plan?.decidedAt, plan?.tries], ["restore", "fix", Date.UTC(2026, 11, 22, 12), NOON, 1]);
  const after = contentsOf(dir);
  assert.equal(after[DB_FILE], "新しい控え");
  for (const part of ["", "-wal", "-shm"]) assert.equal(after[`${DB_FILE}.broken-20261223T120000000Z${part}`], `壊れた DB${part}`);
  assert.equal(after[`${DB_FILE}-wal`], undefined);
  assert.equal(after[path.join(DB_BACKUPS_FOLDER, NEW)], "新しい控え");
  assert.equal(after["trash/1/a.txt"], "ゴミ箱");
});

test("新しく始める: DB と組のフォルダもよけ、AI の設定の写しは残す。戻す前に戻すと、全部が元の所へ戻る", () => {
  const dir = brokenDir();
  const before = contentsOf(dir);
  assert.equal(run(dir, { kind: "fresh" })?.kind, "fresh");
  const id = "20261223T120000000Z";
  const after = contentsOf(dir);
  assert.equal(after[DB_FILE], undefined);
  assert.equal(after[`trash-kept-${id}/1/a.txt`], "ゴミ箱");
  assert.equal(after[`uploads-kept-${id}/1.png`], "添付");
  assert.equal(after[`file-snapshots-kept-${id}/9/x`], "ファイルの控え");
  assert.equal(after["file-snapshots/ai-config/y"], "AI の設定の写し");
  assert.equal(run(dir, { kind: "undo" }, 1), null);
  assert.deepEqual(contentsOf(dir), before);
  assert.equal(readRestorePlan(dir), null);
});

/** 名前替えの n 回目の前か後で落ちる */
function dieAt(n: number, when: "before" | "after", work: () => void): boolean {
  const rename = fs.renameSync;
  let count = 0;
  let died = false;
  const spy = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
    count++;
    if (count === n && when === "before") throw ((died = true), new Error("ここで落ちた"));
    rename(from, to);
    if (count === n) throw ((died = true), new Error("ここで落ちた"));
  });
  try {
    work();
  } catch (e) {
    if (!died) throw e;
  } finally {
    spy.mockRestore();
  }
  return died;
}

const restoreNew: RestoreChoice = { kind: "restore", name: NEW };
const restoreOld: RestoreChoice = { kind: "restore", name: OLD };
const SCENARIOS: { name: string; db?: boolean; choices: RestoreChoice[] }[] = [
  { name: "控えに戻す", choices: [restoreNew] },
  { name: "DB がないまま控えに戻す", db: false, choices: [restoreNew] },
  { name: "新しく始める", db: false, choices: [{ kind: "fresh" }] },
  { name: "2 回続けて戻す", choices: [restoreNew, restoreOld] },
  { name: "戻してから、戻す前に戻す", choices: [restoreNew, { kind: "undo" }] },
  { name: "2 回続けて戻してから、戻す前に戻す", choices: [restoreNew, restoreOld, { kind: "undo" }] },
  { name: "新しく始めてから、控えに戻す", choices: [{ kind: "fresh" }, restoreNew] },
];

test.each(SCENARIOS)("$name: どの名前替えの前後で落ちても、開き直すと同じ所に着く", ({ db, choices }) => {
  const last = choices.length - 1;
  const prepared = () => {
    const dir = brokenDir({ db });
    choices.slice(0, last).forEach((choice, i) => run(dir, choice, i));
    return dir;
  };
  const straight = prepared();
  run(straight, choices[last], last);
  const goal = contentsOf(straight);
  let deaths = 0;
  for (const when of ["before", "after"] as const) {
    for (let n = 1; ; n++) {
      const dir = prepared();
      const start = contentsOf(dir);
      if (!dieAt(n, when, () => run(dir, choices[last], last))) break;
      deaths++;
      run(dir, null, last + 1);
      // 決める前に落ちたら元のまま。もう一度選べば進む
      if (JSON.stringify(contentsOf(dir)) === JSON.stringify(start)) run(dir, choices[last], last);
      assert.deepEqual(contentsOf(dir), goal, `${when} ${n}`);
    }
  }
  assert.ok(deaths >= 4);
  if (choices[last].kind === "undo") assert.deepEqual(goal, contentsOf(brokenDir({ db })));
});

test("使えない控え・決まった形でない名前を選んだら、何も変えずに投げる", () => {
  const dir = brokenDir();
  clearPage(path.join(dir, DB_BACKUPS_FOLDER, NEW), "notes");
  const before = fs.readdirSync(dir).sort();
  assert.throws(() => run(dir, restoreNew));
  assert.throws(() => run(dir, { kind: "restore", name: "../kickoff.db" }), /控えの名前ではありません/);
  assert.throws(() => run(dir, { kind: "undo" }), /戻す前の DB がありません/);
  assert.deepEqual(fs.readdirSync(dir).sort(), before);
});

test("直しの途中で落ち続けたら、4 回目は始めずに投げる。別の控えを選べば数え直す", () => {
  const dir = brokenDir();
  run(dir, restoreNew);
  assert.equal(run(dir, null)?.tries, 2);
  assert.equal(run(dir, null)?.tries, 3);
  assert.throws(() => run(dir, null), /続けて途中で止まりました/);
  assert.equal(run(dir, restoreOld, 1)?.tries, 1);
  assert.equal(contentsOf(dir)[DB_FILE], "古い控え");
});

test("ファイルの直しの途中で止まり続けたら、投げずに、飛ばす印の付いた進み具合を返し続ける", () => {
  const dir = brokenDir();
  const plan = run(dir, restoreNew)!;
  writeRestorePlan(dir, { ...plan, state: "files", pending: ["trash"] });
  const seen = Array.from({ length: 5 }, () => run(dir, null)!);
  assert.deepEqual(seen.map(givesUpFiles), [false, false, true, true, true]);
  for (const { pending } of seen) assert.deepEqual(pending, ["trash"]);
});
