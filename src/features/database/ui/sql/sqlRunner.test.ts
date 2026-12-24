import assert from "node:assert/strict";
import { test } from "vitest";
import type { SqlStatement } from "@shared/database/sqlStatements";
import type { DbQueryResult } from "@shared/database/types";
import { settle } from "@shared/foundation/testing/async";
import { createSqlRunner, type SqlPort, type SqlTarget } from "./sqlRunner";

const target: SqlTarget = { projectId: 1, connectionId: 1, worktree: null, tabKey: "q", engine: "postgres" };
const statements = (...sqls: string[]): SqlStatement[] => sqls.map((text) => ({ text, start: 0, end: text.length }));
const rows = (n: number, truncated = false): DbQueryResult => ({ columns: [{ name: "n", type: "int" }], rows: [[n]], truncated, affected: null, duration_ms: 1, in_transaction: false });

/** 答えを手で返すコアの偽物。コアと同じく、流している間に次の文が届いたら前の文を止め、重なりを数える */
function open() {
  const sent: string[] = [];
  let live: { resolve: (r: DbQueryResult) => void; reject: (e: Error) => void } | null = null;
  let overlaps = 0;
  const end = () => {
    const ended = live;
    live = null;
    return ended;
  };
  const port: SqlPort = {
    send: (_target, { sql, offset }) => {
      const before = end();
      if (before) overlaps++;
      before?.reject(new Error("止めました"));
      sent.push(offset === undefined ? sql : `${sql} +${offset}`);
      return new Promise((resolve, reject) => void (live = { resolve, reject }));
    },
    cancel: () => end()?.reject(new Error("止めました")),
    refreshPending: async () => {},
  };
  const runner = createSqlRunner(port);
  return {
    runner,
    sent,
    overlaps: () => overlaps,
    /** 流している文に答える（Error なら DB の失敗） */
    answer: async (reply: DbQueryResult | Error) => {
      const l = end();
      assert.ok(l, "流している文がない");
      if (reply instanceof Error) l.reject(reply);
      else l.resolve(reply);
      await settle();
    },
    /** 結果の一覧を短く */
    view: () =>
      runner.get().runs.map((r) => {
        if (r.evicted) return "捨てた";
        if (r.stopped) return "止めた";
        if (r.skipped) return "流していない";
        return r.error ? `失敗: ${r.error}` : r.result!.rows.map((row) => row[0]).join(",");
      }),
  };
}

test("execute: 1 つずつ流し、失敗した文で止めて残りは「流していない」にする", async () => {
  const t = open();
  void t.runner.execute(target, statements("select 1", "select x", "select 3"), false);
  assert.equal(t.runner.get().running, true);
  await t.answer(rows(1));
  await t.answer(new Error("x がない"));
  assert.deepEqual(t.view(), ["1", "失敗: x がない", "流していない"]);
  assert.deepEqual(t.sent, ["select 1", "select x"]);
  assert.equal(t.runner.get().shown, 1);
  assert.equal(t.runner.get().running, false);
});

test("stop: 流している文を止め、残りは流さない", async () => {
  const t = open();
  void t.runner.execute(target, statements("select 1", "select 2"), false);
  t.runner.stop(target);
  await settle();
  assert.deepEqual(t.view(), ["止めた", "流していない"]);
  assert.deepEqual(t.sent, ["select 1"]);
});

test("more: 読んだ行の後ろに続きを足す。失敗したら読んだ行を残す", async () => {
  const t = open();
  void t.runner.execute(target, statements("select 1"), false);
  await t.answer(rows(1, true));
  void t.runner.more(target, 0);
  assert.equal(t.sent.at(-1), "select 1 +1");
  await t.answer(rows(2, true));
  assert.deepEqual(t.view(), ["1,2"]);
  void t.runner.more(target, 0);
  await t.answer(new Error("切れました"));
  assert.deepEqual(t.view(), ["1,2"]);
  assert.equal(t.runner.get().runs[0].moreError, "切れました");
});

test("evict・restore: 行のある結果を捨て、読み取りの文だけを 1 つずつ流し直す", async () => {
  const t = open();
  void t.runner.execute(target, statements("select 1", "insert into t values (1) returning id", "select 3"), false);
  for (const n of [1, 2, 3]) await t.answer(rows(n));
  t.runner.evict();
  assert.deepEqual(t.view(), ["捨てた", "捨てた", "捨てた"]);
  void t.runner.restore(target);
  await t.answer(rows(10));
  await t.answer(rows(30));
  assert.deepEqual(t.view(), ["10", "捨てた", "30"]);
  assert.equal(t.overlaps(), 0);
});
