// API のテスト: 控えの版（読めない控え・新しすぎる控えの取り込み・取り込みの途中で DB が断ったとき・起動したときの前の版の書き直し）。
// 版ごとの読み方そのものは backup.test.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { TASK_BACKUP_FILE } from "@shared/tasks/names";
import type { PendingFolder } from "@shared/tasks/types";
import { setup, until } from "@/app/core/testing/testServer";
import { TASK_BACKUP_VERSION } from "./backupSchema";

function setupBackups() {
  const t = setup({ features: ["tasks"] });
  const projectId = t.project.id;
  const root = path.join(t.noteFake.defaultDir, t.project.name, "_tasks");
  const board = async () => (await t.api("GET /api/projects/:projectId/tasks", { params: { projectId } })).body;
  const pendingOf = async (folder: string): Promise<PendingFolder | undefined> => (await board()).pending.find((p) => p.folder === folder);
  const importFolders = async (...folders: string[]) => (await t.api("POST /api/projects/:projectId/task-imports", { params: { projectId }, body: { folders } })).body;
  const state = async (number: number) => (await t.api("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } })).body.task.state;
  /** タスクの置き場にフォルダと中のファイルを作る（Kickoff の外で置いたもの） */
  const folder = (name: string, files: Record<string, string>) => {
    fs.mkdirSync(path.join(root, name), { recursive: true });
    for (const [file, content] of Object.entries(files)) fs.writeFileSync(path.join(root, name, file), content);
  };
  const backupText = (folderName: string) => fs.readFileSync(path.join(root, folderName, TASK_BACKUP_FILE), "utf8");
  return { ...t, projectId, root, board, pendingOf, importFolders, state, folder, backupText };
}

/** 新しい Kickoff が書いた控え（版がいまより新しく、知らない状態を持つ） */
const tooNewBackup = JSON.stringify({ kind: "kickoff-task", version: TASK_BACKUP_VERSION + 1, number: 6, name: "新しい", state: "まだない状態" });

test("読めない控え・新しすぎる控え: 取り込み待ちに「控えなし」と分けて出し、名前の印の状態で取り込む。読めない控えは別の名前で残し、新しすぎる控えは書き直さない", async () => {
  const { root, pendingOf, importFolders, state, folder, backupText, api, projectId } = setupBackups();
  folder("0005_【済】壊れた", { [TASK_BACKUP_FILE]: "{ 壊れた", "【済】壊れた.md": "仕様" });
  folder("0006_新しい", { [TASK_BACKUP_FILE]: tooNewBackup });
  assert.deepEqual(
    [await pendingOf("0005_【済】壊れた"), await pendingOf("0006_新しい")].map((p) => [p?.mark, p?.backup, p?.backup_problem]),
    [
      ["done", null, "unreadable"],
      [null, null, "too_new"],
    ],
  );

  const result = await importFolders("0005_【済】壊れた", "0006_新しい");
  assert.deepEqual([result.imported, result.failed], [[5, 6], []]);
  assert.equal(result.kept_backups.length, 1);
  const kept = result.kept_backups[0];
  assert.equal(kept?.folder, "0005_壊れた");
  assert.match(kept?.file ?? "", /^\.kickoff-task\.unreadable-\d{8}T\d{9}Z\.json$/);
  // 読めない控えの中身は別の名前で残り、控えはいまの版で書き直す
  assert.equal(fs.readFileSync(path.join(root, "0005_壊れた", kept?.file ?? ""), "utf8"), "{ 壊れた");
  assert.deepEqual([JSON.parse(backupText("0005_壊れた")).version, await state(5)], [TASK_BACKUP_VERSION, "done"]);
  // 新しすぎる控えは、取り込んだあとも、タスクを変えたあとも書き直さない
  assert.equal(await state(6), "spec_writing");
  assert.equal((await api("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: 6 }, body: { state: "impl_waiting", via: "menu" } })).status, 200);
  assert.equal(await state(6), "impl_waiting");
  assert.equal(backupText("0006_新しい"), tooNewBackup);
});

test("取り込みの途中で DB が断ったら: タスクを残さず、印を外したフォルダの名前を戻す（取り込み待ちに印のまま残る）", async () => {
  const { root, board, pendingOf, importFolders, folder } = setupBackups();
  // DB が断る中身（手で直した控え。参考資料のメモが空の文字。DB はメモに空の文字を入れない）
  const backup = {
    kind: "kickoff-task",
    version: TASK_BACKUP_VERSION,
    number: 9,
    name: "断る",
    state: "done",
    state_changed_at: "2026-11-02T00:00:00.000Z",
    cancel_reason: null,
    impl_workplace_kind: null,
    impl_worktree_path: null,
    step_lists: [{ kind: "impl", number: 1, finding_count: null, created_at: "2026-11-01T00:00:00.000Z", used_at: "2026-11-01T00:00:00.000Z", confirmed_at: null }],
    steps: [{ text: "作る", list: 0, goal: false, checked_at: null, checked_by: null }],
    reviews: [],
    findings: [],
    github_links: [],
    branches: [],
    waits: [],
    refs: [{ kind: "url", target: "https://example.com", memo: "" }],
    history: [],
  };
  folder("0009_【済】断る", { [TASK_BACKUP_FILE]: JSON.stringify(backup), "【済】断る.md": "仕様" });

  const result = await importFolders("0009_【済】断る");
  assert.deepEqual([result.imported, result.failed.map((f) => f.folder), result.kept_backups], [[], ["0009_【済】断る"], []]);
  // 入れかけたタスク（リストとステップを入れたあと）は残らない
  assert.deepEqual(
    (await board()).tasks.map((t) => t.number),
    [],
  );
  // フォルダと、中の同じ名前のファイルの名前は、印のあるものに戻る
  assert.deepEqual(fs.readdirSync(root).sort(), ["0009_【済】断る"]);
  assert.deepEqual(fs.readdirSync(path.join(root, "0009_【済】断る")).filter((f) => !f.startsWith(".")), ["【済】断る.md"]);
  assert.equal((await pendingOf("0009_【済】断る"))?.mark, "done");
});

test("起動したとき: DB にあるタスクの前の版の控えを、いまの版に書き直す（控えのほうが新しいもの・新しすぎるものには触らない）", async () => {
  const { api, projectId, backupText, root, startFeature } = setupBackups();
  for (const name of ["書き直す", "控えが新しい", "新しすぎる"]) assert.equal((await api("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { name } })).status, 201);
  const write = (folderName: string, value: unknown) => fs.writeFileSync(path.join(root, folderName, TASK_BACKUP_FILE), typeof value === "string" ? value : JSON.stringify(value));
  // 前の Kickoff が書いた控え（いまと同じ中身で、版だけ 1）
  const asLegacy = (folderName: string, patch: Record<string, unknown> = {}) => ({ ...JSON.parse(backupText(folderName)), version: 1, ...patch });
  write("0001_書き直す", asLegacy("0001_書き直す"));
  // ほかの Kickoff があとから書いた控え（DB の中身より新しい時刻を持つ）
  const newer = asLegacy("0002_控えが新しい", { state_changed_at: "2099-01-01T00:00:00.000Z" });
  write("0002_控えが新しい", newer);
  write("0003_新しすぎる", tooNewBackup);

  startFeature("tasks");
  await until(() => JSON.parse(backupText("0001_書き直す")).version === TASK_BACKUP_VERSION);
  assert.equal(JSON.parse(backupText("0001_書き直す")).name, "書き直す");
  assert.deepEqual(JSON.parse(backupText("0002_控えが新しい")), newer);
  assert.equal(backupText("0003_新しすぎる"), tooNewBackup);
});
