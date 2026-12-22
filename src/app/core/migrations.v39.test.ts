import assert from "node:assert/strict";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test } from "vitest";
import { DB_FILE, openDb } from "@/foundation/core/db/db";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { MIGRATIONS } from "./migrations";

/** v38 の DB に、プロジェクト・チャット・記録を入れる形 */
function seedV38(db: DatabaseSync) {
  const id = (sql: string, ...params: (string | number | null)[]) => Number(db.prepare(sql).get(...params)!.id);
  const project = id("INSERT INTO projects (name, repo_path, provider, hue, position) VALUES ('p', '/work/p', 'claude', 0, 1) RETURNING id");
  const chat = (provider: string, session: string | null, extra: { parent?: number; worktree?: string; trashed?: boolean } = {}) =>
    id(
      `INSERT INTO chats (project_id, provider, permission_mode, status, session_id, parent_chat_id, worktree_path, trashed_at, trashed_with)
       VALUES (?, ?, 'default', 'completed', ?, ?, ?, ?, ?) RETURNING id`,
      project,
      provider,
      session,
      extra.parent ?? null,
      extra.worktree ?? null,
      extra.trashed ? "2026-12-01T00:00:00.000Z" : null,
      extra.trashed ? "t" : null,
    );
  const event = (chatId: number, type: string, data: object) => id("INSERT INTO chat_events (chat_id, type, data) VALUES (?, ?, ?) RETURNING id", chatId, type, JSON.stringify(data));
  const left = (chatId: number, provider: string, session: string) => db.prepare("INSERT INTO chat_provider_sessions (chat_id, provider, session_id) VALUES (?, ?, ?)").run(chatId, provider, session);
  return { chat, event, left };
}

/** v38 の DB を作って v39 へ移し、写し元の行を「会話 < 写し元 (AI フォルダ)」の並びで返す */
function lineageAfter(seed: (s: ReturnType<typeof seedV38>) => void): string[] {
  const file = path.join(tempDir(), DB_FILE);
  const v38 = openDb(file, MIGRATIONS.slice(0, 38));
  seed(seedV38(v38));
  v38.close();
  const db = openDb(file, MIGRATIONS.slice(0, 39));
  try {
    const rows = db.prepare("SELECT * FROM session_sources ORDER BY session_id, source_id").all() as { session_id: string; source_id: string; source_provider: string; source_cwd: string }[];
    return rows.map((r) => `${r.session_id} < ${r.source_id} (${r.source_provider} ${r.source_cwd})`);
  } finally {
    db.close();
  }
}

test("移行 v39: 前からある子と孫の会話に、さかのぼった先のチャットが使った会話を全部、写し元として付ける（ゴミ箱のチャットも）", () => {
  const rows = lineageAfter(({ chat, event }) => {
    const parent = chat("codex", "p2", { worktree: "/work/wt" });
    event(parent, "init", { session_id: "p1" });
    event(parent, "result", { session_id: "p2" });
    const child = chat("codex", "c1", { parent, trashed: true });
    event(child, "init", { session_id: "c1" });
    chat("codex", "g1", { parent: child });
    // 会話のない子・子のないチャットには付かない
    chat("codex", null, { parent });
    chat("codex", "alone");
  });
  assert.deepEqual(rows, ["c1 < p1 (codex /work/wt)", "c1 < p2 (codex /work/wt)", "g1 < c1 (codex /work/p)", "g1 < p1 (codex /work/wt)", "g1 < p2 (codex /work/wt)"]);
});

test("移行 v39: 写した印があれば、親ではなく印のチャットを写し元にし、印より前の記録の会話には付けない", () => {
  const rows = lineageAfter(({ chat, event }) => {
    const parent = chat("codex", "p1");
    const from = chat("codex", "f1");
    const child = chat("codex", "c2", { parent });
    event(child, "init", { session_id: "c0" });
    event(child, "conversation_copied", { from_chat_id: from, through: 1 });
    event(child, "init", { session_id: "c1" });
    // 写した元のチャットがもうない印は、割り出せないので付けない
    event(chat("codex", "x1", { parent }), "conversation_copied", { from_chat_id: 9999, through: 1 });
  });
  assert.deepEqual(rows, ["c1 < f1 (codex /work/p)", "c2 < f1 (codex /work/p)"]);
});

test("移行 v39: 写し元の AI は、その記録のときの担当（切り替える前は from、あとは to。離れた AI の覚えはその AI）", () => {
  const rows = lineageAfter(({ chat, event, left }) => {
    const parent = chat("gemini", "gem");
    event(parent, "init", { session_id: "cla" });
    event(parent, "provider_switched", { from: "claude", to: "codex" });
    event(parent, "init", { session_id: "cod" });
    event(parent, "provider_switched", { from: "codex", to: "gemini" });
    event(parent, "init", { session_id: "gem" });
    left(parent, "claude", "cla-left");
    // 子が親と同じ会話を指していても、自分自身は写し元にしない
    const child = chat("gemini", "child", { parent });
    event(child, "init", { session_id: "gem" });
  });
  const sources = (id: string) => rows.filter((r) => r.startsWith(`${id} <`)).map((r) => r.replace(/^.* < (\S+) \((\S+) .*$/, "$1=$2"));
  assert.deepEqual(sources("child"), ["cla=claude", "cla-left=claude", "cod=codex", "gem=gemini"]);
  assert.deepEqual(sources("gem"), ["cla=claude", "cla-left=claude", "cod=codex"]);
});
