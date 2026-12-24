import assert from "node:assert/strict";
import { test } from "vitest";
import type { SqlStatement } from "@shared/database/sqlStatements";
import { skipRest } from "./skipRest";

const statements: SqlStatement[] = ["select 1", "select 2", "select 3"].map((text, i) => ({ text, start: i * 10, end: i * 10 + 8 }));

test("skipRest: 失敗・止めた文のあとの文を、流したときの様子で「流していません」にする", () => {
  assert.deepEqual(skipRest(statements, [{ sql: "select 1", write: true, connectionId: 1, error: "x" }]), [
    { sql: "select 1", write: true, connectionId: 1, error: "x" },
    { sql: "select 2", write: true, connectionId: 1, skipped: true },
    { sql: "select 3", write: true, connectionId: 1, skipped: true },
  ]);
  assert.deepEqual(skipRest(statements, [{ sql: "select 1", write: false, connectionId: 1 }, { sql: "select 2", write: false, connectionId: 1, stopped: true }]), [
    { sql: "select 1", write: false, connectionId: 1 },
    { sql: "select 2", write: false, connectionId: 1, stopped: true },
    { sql: "select 3", write: false, connectionId: 1, skipped: true },
  ]);
});

test("skipRest: 最後の文が通った・残りがなければ足さない", () => {
  const ok = [{ sql: "select 1", write: false, connectionId: 1 }];
  assert.deepEqual(skipRest(statements, ok), ok);
  assert.deepEqual(skipRest(statements, []), []);
  const last = [...statements.slice(0, 2).map((s) => ({ sql: s.text, write: false, connectionId: 1 })), { sql: "select 3", write: false, connectionId: 1, error: "x" }];
  assert.deepEqual(skipRest(statements, last), last);
});
