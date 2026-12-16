import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";
import { createTaskBranchSettingsStore } from "@/features/tasks/core/db/branchSettings";
import { DEFAULT_TASK_BRANCH_SETTINGS } from "@shared/tasks/branches";

test("移行 v23: v22 の DB を開くと tasks の実装作業場所列と task_branch_settings が追加され、既存タスクは未記録（null）のまま読める", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v22 = openDb(file, MIGRATIONS.slice(0, 22));
  const project = Number(v22.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const taskId = Number(v22.prepare("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, 1, '0001_テスト', 'considering') RETURNING id").get(project)!.id);
  v22.close();

  const db = openDb(file, MIGRATIONS.slice(0, 23));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 23);
    const taskRow = db.prepare("SELECT impl_workplace_kind, impl_worktree_path FROM tasks WHERE id = ?").get(taskId) as {
      impl_workplace_kind: string | null;
      impl_worktree_path: string | null;
    };
    assert.deepEqual(
      { impl_workplace_kind: taskRow.impl_workplace_kind, impl_worktree_path: taskRow.impl_worktree_path },
      { impl_workplace_kind: null, impl_worktree_path: null },
    );

    // 空文字のパス・接頭辞や真偽値以外の制約が働く
    assert.throws(() => db.prepare("UPDATE tasks SET impl_workplace_kind = 'worktree', impl_worktree_path = '' WHERE id = ?").run(taskId));
    // 実装した作業場所の種類とパスの組（ワークツリーのときだけパスがある）も DB が守る
    const setImpl = db.prepare("UPDATE tasks SET impl_workplace_kind = ?, impl_worktree_path = ? WHERE id = ?");
    assert.throws(() => setImpl.run("worktree", null, taskId), /CHECK constraint failed/);
    assert.throws(() => setImpl.run("main", "/tmp/wt", taskId), /CHECK constraint failed/);
    assert.throws(() => setImpl.run(null, "/tmp/wt", taskId), /CHECK constraint failed/);
    setImpl.run("worktree", "/tmp/wt", taskId);
    setImpl.run("main", null, taskId);
    setImpl.run(null, null, taskId);
    assert.throws(() => db.prepare("INSERT INTO task_branch_settings (project_id, default_prefix, ai_can_edit_prefix) VALUES (?, '', 1)").run(project));
    assert.throws(() => db.prepare("INSERT INTO task_branch_settings (project_id, default_prefix, ai_can_edit_prefix) VALUES (?, 'fix/', 2)").run(project));

    const branchSettings = createTaskBranchSettingsStore(db);
    assert.deepEqual(branchSettings.get(project), DEFAULT_TASK_BRANCH_SETTINGS);
    assert.deepEqual(branchSettings.set(project, { default_prefix: null, ai_can_edit_prefix: false }), {
      default_prefix: null,
      ai_can_edit_prefix: false,
    });
    assert.deepEqual(branchSettings.get(project), { default_prefix: null, ai_can_edit_prefix: false });
  } finally {
    db.close();
  }
});
