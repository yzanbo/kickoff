import assert from "node:assert/strict";
import { test } from "vitest";
import { runPlaceOf, tableConnectionOf } from "./runPlace";
import type { DbConnection } from "./types";

const server = { id: 1, engine: "postgres", host: "db", port: 5432, database: "app", username: "u", file_path: null, ssh: null, prep: null } as const;
const place = (patch: Partial<DbConnection> = {}, worktree: string | null = null) => runPlaceOf({ ...server, ...patch }, worktree);

test("runPlaceOf: 別の DB を読むことになる変更で替わる", () => {
  const ssh = { host: "bastion", port: null, user: null, identity_file: null };
  const prep = { prepare: [], cleanup: [], tunnel: "ssh -L {local_port}:db:5432 b", password: null, my_ip_url: null };
  for (const patch of [{ id: 2 }, { host: "db2" }, { port: 5433 }, { database: "other" }, { username: "v" }, { engine: "mysql" }, { ssh }, { prep }] satisfies Partial<DbConnection>[]) {
    assert.notEqual(place(patch), place(), JSON.stringify(patch));
  }
});

test("runPlaceOf: 同じ DB のままの変更（名前・色分け・守りなど）では替わらない", () => {
  assert.equal(place({ name: "別の名前", environment: "staging", read_only: true, position: 9, note_path: "a.md", check_note: "x", updated_at: "2027-01-01" }), place());
  // サーバーの DB は、どの作業場所から見ても同じ
  assert.equal(place({}, "/w"), place());
});

test("runPlaceOf: SQLite はファイルと作業場所で替わる（ワークツリーでは、その中の同じパスのファイルを開く）", () => {
  const file = { engine: "sqlite", host: null, port: null, database: null, username: null, file_path: "app.db" } as const;
  assert.notEqual(place(file, "/w"), place(file));
  assert.notEqual(place({ ...file, file_path: "b.db" }), place(file));
});

test("tableConnectionOf: タブが DB の名前を持てば、接続の既定の DB だけを替えても替わらない。つなぐサーバーを替えれば替わる", () => {
  const at = (patch: Partial<DbConnection>, database: string | null) => runPlaceOf(tableConnectionOf({ ...server, ...patch }, { database, schema: "public" }), null);
  assert.equal(at({ database: "other" }, "app"), at({}, "app"));
  assert.notEqual(at({ database: "other" }, null), at({}, null));
  assert.notEqual(at({ host: "db2" }, "app"), at({}, "app"));
});
