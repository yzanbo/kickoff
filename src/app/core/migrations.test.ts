import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

test("移行 v2: v1 の DB を開くと projects に種類の列（kind）が足され、あったプロジェクトはふつうのプロジェクト（NULL）のまま", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v1 = openDb(file, MIGRATIONS.slice(0, 1));
  v1.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1)").run();
  v1.close();
  const db = openDb(file, MIGRATIONS.slice(0, 2));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 2);
    assert.deepEqual(
      db.prepare("SELECT name, kind FROM projects").all().map((r) => ({ ...r })),
      [{ name: "p", kind: null }],
    );
    // 値の一覧は CHECK にしない（種類を増やしても表を作り直さない）。空文字は「ない」と紛れるので断る
    db.prepare("UPDATE projects SET kind = 'common'").run();
    assert.throws(() => db.prepare("UPDATE projects SET kind = ''").run(), /CHECK constraint failed/);
  } finally {
    db.close();
  }
});

test("移行 v3: v2 の DB を開くとノートの外の画像の表（範囲・許可・覚え書き）が足され、プロジェクトを消すと一緒に消える", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v2 = openDb(file, MIGRATIONS.slice(0, 2));
  v2.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1)").run();
  v2.close();
  const db = openDb(file, MIGRATIONS.slice(0, 3));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 3);
    const id = (db.prepare("SELECT id FROM projects").get() as { id: number }).id;
    const scope = Number(db.prepare("INSERT INTO note_image_scopes (project_id, path) VALUES (?, 'a.md')").run(id).lastInsertRowid);
    db.prepare("INSERT INTO note_image_hosts (scope_id, host) VALUES (?, 'example.com')").run(scope);
    db.prepare("INSERT INTO note_image_cache (scope_id, key, host, content_type, size) VALUES (?, 'k', 'example.com', 'image/png', 3)").run(scope);
    assert.throws(() => db.prepare("INSERT INTO note_image_scopes (project_id, path) VALUES (?, '')").run(id), /CHECK constraint failed/);
    assert.throws(() => db.prepare("INSERT INTO note_image_scopes (project_id, path) VALUES (?, 'a.md')").run(id), /UNIQUE constraint failed/);
    db.prepare("DELETE FROM projects WHERE id = ?").run(id);
    const count = (table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    assert.deepEqual([count("note_image_scopes"), count("note_image_hosts"), count("note_image_cache")], [0, 0, 0]);
    // 範囲の ID は使い回さない（覚えた画像のフォルダ名なので）
    const next = Number(db.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('B', '/tmp/b', 'claude', 0, 2) RETURNING id").get()!.id);
    assert.ok(Number(db.prepare("INSERT INTO note_image_scopes (project_id, path) VALUES (?, 'a.md')").run(next).lastInsertRowid) > scope);
  } finally {
    db.close();
  }
});

test("移行 v4: v3 の DB を開くと projects にアイコンの列が足され（あったプロジェクトは頭文字 = NULL のまま）、画像の表はプロジェクトを消すと一緒に消える", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v3 = openDb(file, MIGRATIONS.slice(0, 3));
  v3.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1)").run();
  v3.close();
  const db = openDb(file, MIGRATIONS.slice(0, 4));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 4);
    const row = db.prepare("SELECT id, icon_kind, icon_text, icon_image_at FROM projects").get() as { id: number; icon_kind: null; icon_text: null; icon_image_at: null };
    assert.deepEqual([row.icon_kind, row.icon_text, row.icon_image_at], [null, null, null]);
    // 空文字は「ない」と紛れるので断る
    assert.throws(() => db.prepare("UPDATE projects SET icon_text = ''").run(), /CHECK constraint failed/);
    assert.throws(() => db.prepare("UPDATE projects SET icon_kind = ''").run(), /CHECK constraint failed/);
    const insert = db.prepare("INSERT INTO project_icons (project_id, image, source, crop) VALUES (?, ?, ?, ?)");
    assert.throws(() => insert.run(row.id, new Uint8Array([1]), new Uint8Array([2]), "[]"), /CHECK constraint failed/);
    insert.run(row.id, new Uint8Array([1]), new Uint8Array([2]), JSON.stringify({ x: 0, y: 0, size: 1 }));
    db.prepare("DELETE FROM projects WHERE id = ?").run(row.id);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM project_icons").get() as { n: number }).n, 0);
  } finally {
    db.close();
  }
});

test("移行 v5: v4 の DB を開くと定型文の範囲が別の表に移り（NULL はすべて・番号はそのプロジェクトの行）、プロジェクトを消しても定型文は残る", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v4 = openDb(file, MIGRATIONS.slice(0, 4));
  const project = Number(v4.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  v4.prepare("INSERT INTO snippets (project_id, label, text, position, created_at, updated_at) VALUES (NULL, 'すべて', 'a', 0, 't0', 't1')").run();
  v4.prepare("INSERT INTO snippets (project_id, label, text, position) VALUES (?, NULL, 'b', 1)").run(project);
  v4.close();
  const db = openDb(file, MIGRATIONS.slice(0, 5));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 5);
    assert.deepEqual(
      db.prepare("SELECT id, all_projects, label, text, position FROM snippets ORDER BY position").all().map((r) => ({ ...r })),
      [
        { id: 1, all_projects: 1, label: "すべて", text: "a", position: 0 },
        { id: 2, all_projects: 0, label: null, text: "b", position: 1 },
      ],
    );
    // 作った・変えた時刻もそのまま写す
    assert.deepEqual({ ...db.prepare("SELECT created_at, updated_at FROM snippets WHERE id = 1").get() }, { created_at: "t0", updated_at: "t1" });
    assert.deepEqual(
      db.prepare("SELECT snippet_id, project_id, tag FROM snippet_scopes").all().map((r) => ({ ...r })),
      [{ snippet_id: 2, project_id: project, tag: null }],
    );
    // 1 行にプロジェクトかタグのどちらか 1 つ。同じ定型文に同じプロジェクト・タグは 2 回持たない
    const insert = db.prepare("INSERT INTO snippet_scopes (snippet_id, project_id, tag) VALUES (?, ?, ?)");
    assert.throws(() => insert.run(2, project, "Pin"), /CHECK constraint failed/);
    assert.throws(() => insert.run(2, null, null), /CHECK constraint failed/);
    assert.throws(() => insert.run(2, null, ""), /CHECK constraint failed/);
    assert.throws(() => insert.run(2, project, null), /UNIQUE constraint failed/);
    insert.run(2, null, "Pin");
    assert.throws(() => insert.run(2, null, "Pin"), /UNIQUE constraint failed/);
    // プロジェクトを消すと、そのプロジェクトの行だけが消え、定型文は残る
    db.prepare("DELETE FROM projects WHERE id = ?").run(project);
    assert.deepEqual(
      db.prepare("SELECT snippet_id, project_id, tag FROM snippet_scopes").all().map((r) => ({ ...r })),
      [{ snippet_id: 2, project_id: null, tag: "Pin" }],
    );
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM snippets").get() as { n: number }).n, 2);
    // 定型文を消すと範囲の行も消える
    db.prepare("DELETE FROM snippets WHERE id = 2").run();
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM snippet_scopes").get() as { n: number }).n, 0);
  } finally {
    db.close();
  }
});

test("移行 v6: v5 の DB を開くと、できなかった後片付けの表が足される（済ませられなかった手順は JSON の配列・プロジェクトを消せば消える）", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v5 = openDb(file, MIGRATIONS.slice(0, 5));
  const project = Number(v5.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  v5.close();
  const db = openDb(file, MIGRATIONS.slice(0, 6));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 6);
    const insert = db.prepare("INSERT INTO worktree_cleanup_leftovers (id, project_id, path, branch, steps) VALUES (?, ?, ?, ?, ?)");
    insert.run("c1", project, "/tmp/p-worktrees/a", "a", JSON.stringify(["pull"]));
    // 手順は配列だけ・空文字は「ない」と紛れるので断る
    assert.throws(() => insert.run("c2", project, "/tmp/p-worktrees/b", null, "{}"), /CHECK constraint failed/);
    assert.throws(() => insert.run("c3", project, "/tmp/p-worktrees/b", "", "[]"), /CHECK constraint failed/);
    db.prepare("DELETE FROM projects WHERE id = ?").run(project);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM worktree_cleanup_leftovers").get() as { n: number }).n, 0);
  } finally {
    db.close();
  }
});

test("移行 v7: v6 の DB を開くと、ファイルの控えの表が足される（控えなかったファイルは JSON の配列・チャットを消せば消える）", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v6 = openDb(file, MIGRATIONS.slice(0, 6));
  const project = Number(v6.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const chat = Number(v6.prepare("INSERT INTO chats (project_id, provider, permission_mode, status) VALUES (?, 'claude', 'default', 'idle') RETURNING id").get(project)!.id);
  v6.close();
  const db = openDb(file, MIGRATIONS.slice(0, 7));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 7);
    const insert = db.prepare("INSERT INTO file_snapshots (chat_id, kind, prompt_id, position, workdir, tree, skipped) VALUES (?, ?, ?, ?, ?, ?, ?)");
    insert.run(chat, "start", "u1", 3, "/tmp/p", null, "[]");
    insert.run(chat, "end", null, 5, "/tmp/p", "abc", JSON.stringify([{ path: "big.bin", size: 1, mtime: 2 }]));
    // 控えなかったファイルは配列だけ・空文字は「ない」と紛れるので断る
    assert.throws(() => insert.run(chat, "end", null, 6, "/tmp/p", "abc", "{}"), /CHECK constraint failed/);
    assert.throws(() => insert.run(chat, "start", "", 6, "/tmp/p", null, "[]"), /CHECK constraint failed/);
    db.prepare("DELETE FROM chats WHERE id = ?").run(chat);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM file_snapshots").get() as { n: number }).n, 0);
  } finally {
    db.close();
  }
});

test("移行 v8: v7 の DB を開くとチャットに失敗の扱いの列が足され、もう読んだ失敗だけが確認したになる（未読の失敗・ほかの終わり方は、なし）", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v7 = openDb(file, MIGRATIONS.slice(0, 7));
  const project = Number(v7.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const insert = v7.prepare("INSERT INTO chats (project_id, provider, permission_mode, status, unread, title) VALUES (?, 'claude', 'default', ?, ?, ?)");
  for (const [status, unread, title] of [["failed", 0, "読んだ失敗"], ["failed", 1, "未読の失敗"], ["completed", 0, "完了"], ["cancelled", 1, "中断"]] as const) insert.run(project, status, unread, title);
  v7.close();
  const db = openDb(file, MIGRATIONS.slice(0, 8));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 8);
    assert.deepEqual(
      db.prepare("SELECT title, status, failure_handling FROM chats ORDER BY id").all().map((r) => ({ ...r })),
      [
        { title: "読んだ失敗", status: "failed", failure_handling: "acknowledged" },
        { title: "未読の失敗", status: "failed", failure_handling: null },
        { title: "完了", status: "completed", failure_handling: null },
        { title: "中断", status: "cancelled", failure_handling: null },
      ],
    );
    // 値の一覧は CHECK にしない（値を増やしても表を作り直さない）。空文字は「ない」と紛れるので断る
    db.prepare("UPDATE chats SET failure_handling = 'awaiting_resume' WHERE title = '完了'").run();
    assert.throws(() => db.prepare("UPDATE chats SET failure_handling = ''").run(), /CHECK constraint failed/);
  } finally {
    db.close();
  }
});

test("移行 v10: v9 の DB を開くとタスク候補の記録の表（当時の名前 inbox_events）が足され、中身は JSON のオブジェクトだけ。プロジェクトを消すと一緒に消える", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v9 = openDb(file, MIGRATIONS.slice(0, 9));
  v9.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1)").run();
  v9.close();
  const db = openDb(file, MIGRATIONS.slice(0, 10));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 10);
    const project = (db.prepare("SELECT id FROM projects").get() as { id: number }).id;
    const insert = db.prepare("INSERT INTO inbox_events (project_id, path, kind, actor, detail) VALUES (?, ?, ?, ?, ?)");
    insert.run(project, "見出し/案.md", "added", "ai", JSON.stringify({ path: "見出し/案.md" }));
    // 値の一覧（種類・人か AI か）は CHECK にしない。空のパス・オブジェクトでない中身は断る
    insert.run(project, "見出し/案.md", "renamed_later", "someone", "{}");
    assert.throws(() => insert.run(project, "", "added", "ai", "{}"), /CHECK constraint failed/);
    assert.throws(() => insert.run(project, "a.md", "added", "ai", "[]"), /CHECK constraint failed/);
    assert.throws(() => insert.run(project, "a.md", "added", "ai", "not json"), /CHECK constraint failed/);
    db.prepare("DELETE FROM projects WHERE id = ?").run(project);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM inbox_events").get() as { n: number }).n, 0);
  } finally {
    db.close();
  }
});

test("移行 v12: v11 の DB を開くとポートの範囲の列が env_range_start になり、渡してある範囲は残る（全プロジェクトで重ならない・0 以下は断る）", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v11 = openDb(file, MIGRATIONS.slice(0, 11));
  const project = Number(v11.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  v11.prepare("INSERT INTO worktrees (path, project_id, env_band, env_created_at) VALUES ('/tmp/p-wt/a', ?, 20100, 't0')").run(project);
  v11.prepare("INSERT INTO worktrees (path, project_id, hue) VALUES ('/tmp/p-wt/b', ?, 10)").run(project);
  v11.close();
  const db = openDb(file, MIGRATIONS.slice(0, 12));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 12);
    assert.deepEqual(
      db.prepare("SELECT path, env_range_start FROM worktrees ORDER BY path").all().map((r) => ({ ...r })),
      [
        { path: "/tmp/p-wt/a", env_range_start: 20100 },
        { path: "/tmp/p-wt/b", env_range_start: null },
      ],
    );
    assert.throws(() => db.prepare("UPDATE worktrees SET env_range_start = 20100 WHERE path = '/tmp/p-wt/b'").run(), /UNIQUE constraint failed/);
    assert.throws(() => db.prepare("UPDATE worktrees SET env_range_start = 0 WHERE path = '/tmp/p-wt/b'").run(), /CHECK constraint failed/);
  } finally {
    db.close();
  }
});

test("移行 v14: v13 の DB を開くと受け箱の表・列・種類の値が candidate の名前になり、中身と記録は引き継ぐ（空のパス・両方なしは断ったまま）", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v13 = openDb(file, MIGRATIONS.slice(0, 13));
  const project = Number(v13.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const task = Number(v13.prepare("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, 1, '0001_案', 'draft') RETURNING id").get(project)!.id);
  v13.prepare("INSERT INTO inbox_items (project_id, path, state, cancel_reason) VALUES (?, '見出し/やめた.md', 'cancelled', '重複')").run(project);
  v13.prepare("INSERT INTO inbox_events (project_id, path, kind, actor, detail) VALUES (?, '見出し/やめた.md', 'added', 'ai', '{\"path\":\"見出し/やめた.md\"}')").run(project);
  const proposal = v13.prepare("INSERT INTO task_proposals (project_id, inbox_path, kind, payload, status) VALUES (?, ?, ?, ?, 'pending')");
  proposal.run(project, "a.md", "inbox_done", "{}");
  proposal.run(project, "b.md", "inbox_cancel", '{"reason":"重複"}');
  v13.prepare("INSERT INTO task_proposals (project_id, task_id, kind, payload, status) VALUES (?, ?, 'done', '{}', 'pending')").run(project, task);
  const event = v13.prepare("INSERT INTO task_events (task_id, kind, actor, detail) VALUES (?, ?, 'user', ?)");
  event.run(task, "created", '{"from_inbox":"案.md"}');
  event.run(task, "created", '{"from_inbox":null}');
  event.run(task, "inbox_added", '{"path":"案.md"}');
  event.run(task, "inbox_moved", '{"from":"a.md","to":"案.md"}');
  event.run(task, "proposal", '{"proposal_id":1,"proposal":"inbox_done","result":"accepted"}');
  event.run(task, "proposal", '{"proposal_id":3,"proposal":"done","result":"rejected"}');
  v13.close();
  const db = openDb(file, MIGRATIONS.slice(0, 14));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 14);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE name LIKE '%inbox%'").all();
    assert.deepEqual(tables, []);
    assert.deepEqual(
      db.prepare("SELECT path, state, cancel_reason FROM candidate_items").all().map((r) => ({ ...r })),
      [{ path: "見出し/やめた.md", state: "cancelled", cancel_reason: "重複" }],
    );
    assert.deepEqual(
      db.prepare("SELECT path, kind, actor FROM candidate_events").all().map((r) => ({ ...r })),
      [{ path: "見出し/やめた.md", kind: "added", actor: "ai" }],
    );
    assert.deepEqual(
      db.prepare("SELECT candidate_path, kind, payload FROM task_proposals ORDER BY id").all().map((r) => ({ ...r })),
      [
        { candidate_path: "a.md", kind: "candidate_done", payload: "{}" },
        { candidate_path: "b.md", kind: "candidate_cancel", payload: '{"reason":"重複"}' },
        { candidate_path: null, kind: "done", payload: "{}" },
      ],
    );
    assert.deepEqual(
      db.prepare("SELECT kind, detail FROM task_events ORDER BY id").all().map((r) => ({ kind: r.kind, detail: JSON.parse(String(r.detail)) })),
      [
        { kind: "created", detail: { from_candidate: "案.md" } },
        { kind: "created", detail: { from_candidate: null } },
        { kind: "candidate_added", detail: { path: "案.md" } },
        { kind: "candidate_moved", detail: { from: "a.md", to: "案.md" } },
        { kind: "proposal", detail: { proposal_id: 1, proposal: "candidate_done", result: "accepted" } },
        { kind: "proposal", detail: { proposal_id: 3, proposal: "done", result: "rejected" } },
      ],
    );
    // 改名した列の CHECK も付いていく（タスクか候補のどちらか 1 つ・空のパスは断る）
    assert.throws(() => db.prepare("INSERT INTO task_proposals (project_id, kind, payload, status) VALUES (?, 'done', '{}', 'pending')").run(project), /CHECK constraint failed/);
    assert.throws(() => db.prepare("INSERT INTO task_proposals (project_id, candidate_path, kind, payload, status) VALUES (?, '', 'candidate_done', '{}', 'pending')").run(project), /CHECK constraint failed/);
    db.prepare("DELETE FROM projects WHERE id = ?").run(project);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM candidate_items").get() as { n: number }).n, 0);
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM candidate_events").get() as { n: number }).n, 0);
  } finally {
    db.close();
  }
});

test("移行 v15: まだ押されていない完了の確かめと、完了のタスクを戻す確かめは「済んでいます」になり、ほかの確かめ・状態はそのまま", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v14 = openDb(file, MIGRATIONS.slice(0, 14));
  const project = Number(v14.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const task = v14.prepare("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, ?, ?, ?) RETURNING id");
  const running = Number(task.get(project, 1, "0001_a", "running")!.id);
  const done = Number(task.get(project, 2, "0002_b", "done")!.id);
  const cancelled = Number(task.get(project, 3, "0003_c", "cancelled")!.id);
  const proposal = v14.prepare("INSERT INTO task_proposals (project_id, task_id, kind, payload, status) VALUES (?, ?, ?, '{}', ?)");
  proposal.run(project, running, "done", "pending");
  proposal.run(project, done, "restore", "pending");
  proposal.run(project, cancelled, "restore", "pending");
  proposal.run(project, running, "done", "accepted");
  proposal.run(project, running, "confirm_steps", "pending");
  v14.close();
  const db = openDb(file, MIGRATIONS.slice(0, 15));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 15);
    const rows = db.prepare("SELECT kind, status, resolved_at IS NOT NULL AS resolved FROM task_proposals ORDER BY id").all().map((r) => ({ ...r }));
    assert.deepEqual(rows, [
      { kind: "done", status: "stale", resolved: 1 },
      { kind: "restore", status: "stale", resolved: 1 },
      { kind: "restore", status: "pending", resolved: 0 },
      { kind: "done", status: "accepted", resolved: 0 },
      { kind: "confirm_steps", status: "pending", resolved: 0 },
    ]);
    assert.deepEqual(
      db.prepare("SELECT state FROM tasks ORDER BY number").all().map((r) => r.state),
      ["running", "done", "cancelled"],
    );
  } finally {
    db.close();
  }
});

test("移行 v16: タスクにいまの回、ステップに回と種類が足され、あったタスクは 1 回目・ステップは 1 回目の実行のリストになる", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v15 = openDb(file, MIGRATIONS.slice(0, 15));
  const project = Number(v15.prepare("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id").get()!.id);
  const task = Number(v15.prepare("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, 1, '0001_a', 'running') RETURNING id").get(project)!.id);
  v15.prepare("INSERT INTO task_steps (task_id, text, position, checked_at, checked_by) VALUES (?, 'a', 0, 't', 'ai'), (?, 'b', 1, NULL, NULL)").run(task, task);
  v15.close();
  const db = openDb(file, MIGRATIONS.slice(0, 16));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 16);
    assert.equal((db.prepare("SELECT round FROM tasks").get() as { round: number }).round, 1);
    assert.deepEqual(
      db.prepare("SELECT text, round, kind, checked_by FROM task_steps ORDER BY position").all().map((r) => ({ ...r })),
      [
        { text: "a", round: 1, kind: "run", checked_by: "ai" },
        { text: "b", round: 1, kind: "run", checked_by: null },
      ],
    );
    // 回は 1 から。種類の値の一覧は CHECK にしない（増やしても表を作り直さない）
    assert.throws(() => db.prepare("UPDATE tasks SET round = 0").run(), /CHECK constraint failed/);
    assert.throws(() => db.prepare("UPDATE task_steps SET round = 0").run(), /CHECK constraint failed/);
    db.prepare("INSERT INTO task_steps (task_id, text, position, round, kind) VALUES (?, 'c', 2, 2, 'review')").run(task);
  } finally {
    db.close();
  }
});

test("移行 v19: v18 の DB を開くと projects の概要の列（description）が消え、あったプロジェクトは残る（新しい DB でも通る）", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v18 = openDb(file, MIGRATIONS.slice(0, 18));
  v18.prepare("INSERT INTO projects (name, description, repo_path, provider, hue, position) VALUES ('p', '古い概要', '/tmp/p', 'claude', 0, 1)").run();
  v18.close();
  const db = openDb(file, MIGRATIONS.slice(0, 19));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 19);
    const cols = (db.prepare("PRAGMA table_info(projects)").all() as { name: string }[]).map((c) => c.name);
    assert.equal(cols.includes("description"), false);
    assert.deepEqual(
      db.prepare("SELECT name, repo_path FROM projects").all().map((r) => ({ ...r })),
      [{ name: "p", repo_path: "/tmp/p" }],
    );
  } finally {
    db.close();
  }
  const fresh = openDb(path.join(tempDir(), DB_FILE), MIGRATIONS);
  try {
    const cols = (fresh.prepare("PRAGMA table_info(projects)").all() as { name: string }[]).map((c) => c.name);
    assert.equal(cols.includes("description"), false);
  } finally {
    fresh.close();
  }
});
