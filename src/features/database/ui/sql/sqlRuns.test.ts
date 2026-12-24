import assert from "node:assert/strict";
import { test } from "vitest";
import type { DbQueryResult } from "@shared/database/types";
import { canReadMore, canRestore, evictRuns, replaceRun, type StatementRun } from "./sqlRuns";

const result = (over: Partial<DbQueryResult>): DbQueryResult => ({ columns: [], rows: [], truncated: false, affected: null, duration_ms: 1, in_transaction: false, ...over });
const read: StatementRun = { sql: "select 1", write: true, connectionId: 1, result: result({ columns: [{ name: "n", type: "int" }], rows: [[1]] }) };

test("evictRuns: 行のある結果だけを捨て、流したときの様子（接続・書き込む間だったか）は残す", () => {
  const update: StatementRun = { sql: "update t set a = 1", write: false, connectionId: 1, result: result({ affected: 3 }) };
  const failed: StatementRun = { sql: "select x", write: false, connectionId: 1, error: "x がない" };
  assert.deepEqual(evictRuns([read, update, failed]), [{ sql: "select 1", write: true, connectionId: 1, evicted: true }, update, failed]);
});

test("canRestore: 捨てた読み取りの文で、同じ接続で流したものだけ", () => {
  const [gone] = evictRuns([read]);
  const place = { engine: "postgres", connectionId: 1 } as const;
  assert.equal(canRestore(gone, place), true);
  assert.equal(canRestore(read, place), false);
  assert.equal(canRestore(gone, { ...place, connectionId: 2 }), false);
  assert.equal(canRestore({ ...gone, sql: "delete from t returning id" }, place), false);
});

test("canReadMore: 同じ接続で流した読み取りの文だけ（替えた接続で続きを読むと、別の DB の行が混ざる）", () => {
  const place = { engine: "postgres", connectionId: 1 } as const;
  assert.equal(canReadMore(read, place), true);
  assert.equal(canReadMore(read, { ...place, connectionId: 2 }), false);
  assert.equal(canReadMore({ ...read, sql: "delete from t returning id" }, place), false);
  assert.equal(canReadMore({ ...read, result: undefined, error: "x" }, place), false);
});

test("replaceRun: 同じ物だけを差し替える（一覧が替わっていれば、そのまま）", () => {
  const other: StatementRun = { ...read };
  const next: StatementRun = { ...read, error: "x" };
  assert.deepEqual(replaceRun([other, read], read, next), [other, next]);
  const replaced = [other];
  assert.equal(replaceRun(replaced, read, next), replaced);
});
