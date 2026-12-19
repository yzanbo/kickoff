import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import { DB_FILE, USER_VERSION_BASE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

const AT = "2026-12-01T00:00:00.000Z";

test("移行 v34: まだ押されていない状態の確かめ（実装待ち・完了・取消・取消から戻す）とステップを変える確かめは済みにし、つなぎ替え・タスク候補の確かめと閉じたものはそのまま", () => {
  const file = path.join(tempDir(), DB_FILE);
  const v33 = openDb(file, MIGRATIONS.slice(0, 33));
  const id = (sql: string, ...params: (string | number | null)[]) => Number(v33.prepare(sql).get(...params)!.id);
  const project = id("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/tmp/p', 'claude', 0, 1) RETURNING id");
  const task = id("INSERT INTO tasks (project_id, number, folder, state) VALUES (?, 1, '0001_t1', 'spec_writing') RETURNING id", project);
  const chat = id("INSERT INTO chats (project_id, provider, permission_mode, status) VALUES (?, 'claude', 'default', 'idle') RETURNING id", project);
  // タスクかタスク候補のどちらかに出した確かめ（閉じたものは閉じた時刻を持つ）
  const propose = (kind: string, extra: Record<string, unknown>, status = "pending", candidate: string | null = null) =>
    id(
      "INSERT INTO task_proposals (project_id, task_id, candidate_path, kind, payload, chat_id, status, resolved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
      project,
      candidate === null ? task : null,
      candidate,
      kind,
      JSON.stringify({ kind, ...extra }),
      chat,
      status,
      status === "pending" ? null : AT,
    );
  const retired = [
    propose("confirm_steps", {}),
    propose("edit_steps", { remove: [1], replace: [] }),
    propose("done", {}),
    propose("cancel", { reason: "やめた" }),
    propose("restore", {}),
  ];
  const kept = [
    propose("relink_chat", { chat_id: chat }),
    propose("candidate_done", {}, "pending", "案.md"),
    propose("candidate_cancel", { reason: "要らない" }, "pending", "別の案.md"),
    propose("done", {}, "accepted"),
    propose("cancel", { reason: "やめた" }, "rejected"),
    propose("confirm_steps", {}, "replaced"),
  ];
  v33.close();

  const db = openDb(file, MIGRATIONS.slice(0, 34));
  try {
    assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, USER_VERSION_BASE + 34);
    const rowOf = (proposalId: number) => ({ ...db.prepare("SELECT kind, status, resolved_at FROM task_proposals WHERE id = ?").get(proposalId) });
    for (const row of retired.map(rowOf)) {
      assert.equal(row.status, "stale", String(row.kind));
      assert.equal(typeof row.resolved_at, "string", String(row.kind));
    }
    assert.deepEqual(kept.map(rowOf), [
      { kind: "relink_chat", status: "pending", resolved_at: null },
      { kind: "candidate_done", status: "pending", resolved_at: null },
      { kind: "candidate_cancel", status: "pending", resolved_at: null },
      { kind: "done", status: "accepted", resolved_at: AT },
      { kind: "cancel", status: "rejected", resolved_at: AT },
      { kind: "confirm_steps", status: "replaced", resolved_at: AT },
    ]);
  } finally {
    db.close();
  }
});
