// 控え（backup.ts）のテスト: 版で読み方を選ぶ・「ない」「読めない」「新しすぎる」を分ける・時刻の拾い方・新しすぎる控えを上書きしない・
// 読めない控えを別の名前で残す・起動したときの前の版の書き直し（控えのほうが新しければ書き直さない）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { TASK_BACKUP_FILE } from "@shared/tasks/names";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { keepUnreadableBackup, latestTimeOf, parseTaskBackup, readTaskBackup, refreshOutdatedBackup, writeTaskBackup } from "./backup";
import { TASK_BACKUP_VERSION, taskBackupSchema, type TaskBackup } from "./backupSchema";

const T0 = "2026-11-01T00:00:00.000Z";
const T1 = "2026-11-02T00:00:00.000Z";
const T2 = "2026-11-03T00:00:00.000Z";

/** いまの版の控えの JSON（patch で一部を変える） */
const currentJson = (patch: Record<string, unknown> = {}) => ({
  kind: "kickoff-task",
  version: TASK_BACKUP_VERSION,
  number: 5,
  name: "控え",
  state: "implementing",
  state_changed_at: T1,
  cancel_reason: null,
  impl_workplace_kind: null,
  impl_worktree_path: null,
  step_lists: [{ kind: "impl", number: 1, finding_count: null, created_at: T0, used_at: T0, confirmed_at: T0 }],
  steps: [{ text: "作る", list: 0, goal: false, checked_at: null, checked_by: null }],
  reviews: [],
  findings: [],
  github_links: [],
  branches: [],
  waits: [{ number: 2, reason: "同じ画面", created_at: T1 }],
  refs: [],
  history: [{ from: "impl_step_writing", to: "implementing", reason: null, actor: "user", at: T1 }],
  ...patch,
});
const current = (patch: Record<string, unknown> = {}): TaskBackup => taskBackupSchema.parse(currentJson(patch));

/** 版 1 の控えの JSON（リストとレビューの記録を持つ前の形。古い状態の id） */
const legacyJson = (patch: Record<string, unknown> = {}) => ({
  kind: "kickoff-task",
  version: 1,
  number: 5,
  name: "控え",
  state: "running",
  state_changed_at: T1,
  cancel_reason: null,
  steps_confirmed_at: T0,
  steps: [{ text: "作る", checked_at: null, checked_by: null }],
  refs: [],
  history: [{ from: "ready", to: "running", reason: null, actor: "user", at: T1 }],
  ...patch,
});

/** 控えを置いたタスクのフォルダ（text をそのまま書く） */
const folderWith = (text: string | null): string => {
  const dir = tempDir();
  if (text !== null) fs.writeFileSync(path.join(dir, TASK_BACKUP_FILE), text);
  return dir;
};
const fileOf = (dir: string) => fs.readFileSync(path.join(dir, TASK_BACKUP_FILE), "utf8");

test("版で読み方を選ぶ: いまの版はいまの形・版 1〜5 は読み替え・新しすぎる版は中を読まず、壊れた・形の違う控えは読めない", () => {
  assert.deepEqual(parseTaskBackup(JSON.stringify(currentJson())), { kind: "ok", backup: current(), version: TASK_BACKUP_VERSION });
  const legacy = parseTaskBackup(JSON.stringify(legacyJson()));
  assert.equal(legacy.kind, "ok");
  assert.equal(legacy.kind === "ok" && legacy.version, 1);
  // 古い状態の id は、いまの状態へ読み替える
  assert.equal(legacy.kind === "ok" && legacy.backup.state, "implementing");
  assert.deepEqual(legacy.kind === "ok" && [legacy.backup.branches, legacy.backup.waits], [[], []]);
  // 版 4（設計の状態がない）と版 5 は完了待ちがないだけ、版 2（完了確認の状態がない）と版 3 はブランチの記録もない
  const { waits: _waits, ...withoutWaits } = currentJson();
  const { branches: _branches, ...withoutBranches } = withoutWaits;
  for (const version of [2, 3]) assert.deepEqual(parseTaskBackup(JSON.stringify({ ...withoutBranches, version })), { kind: "ok", backup: current({ waits: [] }), version });
  for (const version of [4, 5]) assert.deepEqual(parseTaskBackup(JSON.stringify({ ...withoutWaits, version })), { kind: "ok", backup: current({ waits: [] }), version });
  // いまの版なのに欄がない控えは、読めない（黙って空にすると、書き直したときに記録を失う）
  assert.deepEqual(parseTaskBackup(JSON.stringify(withoutWaits)), { kind: "unreadable" });
  // 新しすぎる控えは、中の形を見ずに分ける（頭の番号は、名前の変わったフォルダを見つけるのに使う）
  assert.deepEqual(parseTaskBackup(JSON.stringify({ ...currentJson(), version: TASK_BACKUP_VERSION + 1, state: "まだない状態" })), {
    kind: "too_new",
    version: TASK_BACKUP_VERSION + 1,
    number: 5,
  });
  assert.deepEqual(parseTaskBackup("{ 壊れた"), { kind: "unreadable" });
  assert.deepEqual(parseTaskBackup(JSON.stringify({ kind: "ほかのもの", version: 1 })), { kind: "unreadable" });
  // いまの版なのに知らない状態の id がある（版を上げずに形を変えた）控えは、読めない（「ない」とは分ける）
  assert.deepEqual(parseTaskBackup(JSON.stringify(currentJson({ state: "まだない状態" }))), { kind: "unreadable" });
});

test("ブランチの記録: そのまま読む。追いかけ先のリモートとブランチの片方しかないものは、追いかけ先だけを未記録として読む（DB の制約に合わないので）", () => {
  const branch = { name: "feat", tip: "a".repeat(40), remote: "origin", remote_branch: "feat", remote_repo: "github.com/me/app", recorded_at: T1 };
  assert.deepEqual(current({ branches: [branch, { ...branch, name: "half", remote_branch: null }] }).branches, [branch, { ...branch, name: "half", remote: null, remote_branch: null }]);
});

test("版 1 の読み替え: レビューの記録が空の配列でも、観点のある回には記録を足す（移行と同じ読み方。観点を捨てない）", () => {
  const steps = [
    { text: "作る", checked_at: T1, checked_by: "ai" },
    { text: "型を見る", kind: "review", checked_at: T2, checked_by: "ai" },
  ];
  for (const reviews of [undefined, []]) {
    const read = parseTaskBackup(JSON.stringify(legacyJson({ state: "confirming", steps, ...(reviews ? { reviews } : {}) })));
    assert.equal(read.kind, "ok", `reviews: ${JSON.stringify(reviews)}`);
    const backup = read.kind === "ok" ? read.backup : null;
    assert.deepEqual(
      backup?.reviews.map((r) => [r.side, r.viewpoints.map((v) => [v.part, v.text])]),
      [["impl", [["code", "型を見る"]]]],
      `reviews: ${JSON.stringify(reviews)}`,
    );
    assert.deepEqual(
      backup?.steps.map((s) => s.text),
      ["作る"],
    );
  }
});

test("控えを読む: ファイルがなければ「ない」、あって読めなければ「読めない」", async () => {
  assert.deepEqual(await readTaskBackup(folderWith(null)), { kind: "none" });
  assert.deepEqual(await readTaskBackup(folderWith("")), { kind: "unreadable" });
  assert.equal((await readTaskBackup(folderWith(JSON.stringify(currentJson())))).kind, "ok");
});

test("いちばん新しい時刻: at と …_at のキーの時刻だけを、入れ子の中まで拾う（読めない時刻・ほかのキーは数えない）", () => {
  assert.equal(latestTimeOf(current()), Date.parse(T1));
  const nested = { name: "2030-01-01T00:00:00.000Z", items: [{ checked_at: T2 }, { at: "読めない" }], deep: { x: { created_at: T0 } } };
  assert.equal(latestTimeOf(nested), Date.parse(T2));
  assert.equal(latestTimeOf({}), 0);
});

test("控えを書く: 新しすぎる控えは上書きしない。読めない・前の版・いまの版の控えと、ない控えは書く", async () => {
  const tooNew = JSON.stringify({ ...currentJson(), version: TASK_BACKUP_VERSION + 1 });
  const kept = folderWith(tooNew);
  await writeTaskBackup(kept, current({ state: "done" }));
  assert.equal(fileOf(kept), tooNew);
  for (const text of [null, "{ 壊れた", JSON.stringify(legacyJson()), JSON.stringify(currentJson())]) {
    const dir = folderWith(text);
    await writeTaskBackup(dir, current({ state: "done" }));
    assert.equal(JSON.parse(fileOf(dir)).state, "done", `もとの控え: ${text}`);
  }
  // フォルダがなければ書かない（作らない）
  const gone = path.join(tempDir(), "ない");
  await writeTaskBackup(gone, current());
  assert.equal(fs.existsSync(gone), false);
});

test("読めない控えを残す: 同じフォルダの「.」で始まる別の名前へ移し、中身は変えない", async () => {
  const dir = folderWith("{ 壊れた");
  const name = await keepUnreadableBackup(dir, "2026-11-03T04:05:06.789Z");
  assert.equal(name, ".kickoff-task.unreadable-20261103T040506789Z.json");
  assert.equal(fs.readFileSync(path.join(dir, name), "utf8"), "{ 壊れた");
  assert.equal(fs.existsSync(path.join(dir, TASK_BACKUP_FILE)), false);
});

test("起動したときの書き直し: 前の版の控えを、控えのほうが新しくなければ DB の中身でいまの版に書き直す", async () => {
  // DB と同じ時点の前の版（ほかの時刻は控えのほうが古い）は書き直す
  const same = folderWith(JSON.stringify(legacyJson()));
  assert.equal(await refreshOutdatedBackup(same, () => current({ state: "implementing" })), true);
  assert.deepEqual(JSON.parse(fileOf(same)), JSON.parse(JSON.stringify(current())));
  // 控えのほうが新しい時刻を持つ（ほかの Kickoff があとから書いた）なら、古い DB の中身で消さない
  const newer = JSON.stringify(legacyJson({ history: [{ from: "ready", to: "running", reason: null, actor: "user", at: T2 }] }));
  const kept = folderWith(newer);
  assert.equal(await refreshOutdatedBackup(kept, () => current()), false);
  assert.equal(fileOf(kept), newer);
  // いまの版・新しすぎる・読めない・ない控えには触らず、DB の中身も作らない
  const untouched = [JSON.stringify(currentJson()), JSON.stringify({ ...currentJson(), version: TASK_BACKUP_VERSION + 1 }), "{ 壊れた", JSON.stringify(legacyJson({ state: "まだない状態" }))];
  for (const text of untouched) {
    const dir = folderWith(text);
    assert.equal(
      await refreshOutdatedBackup(dir, () => assert.fail("中身を作らない")),
      false,
    );
    assert.equal(fileOf(dir), text);
  }
  assert.equal(await refreshOutdatedBackup(folderWith(null), () => assert.fail("中身を作らない")), false);
  // 書き直すと決めたときにタスクがなくなっていれば書かない
  const removed = folderWith(JSON.stringify(legacyJson()));
  assert.equal(await refreshOutdatedBackup(removed, () => null), false);
  assert.equal(JSON.parse(fileOf(removed)).version, 1);
});
