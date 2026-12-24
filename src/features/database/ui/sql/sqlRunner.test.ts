import assert from "node:assert/strict";
import { test } from "vitest";
import type { SqlStatement } from "@shared/database/sqlStatements";
import type { DbQueryResult } from "@shared/database/types";
import { createSerial } from "@shared/foundation/serial";
import { settle } from "@shared/foundation/testing/async";
import { createSqlRunner, type SqlPort, type SqlTarget } from "./sqlRunner";

const target: SqlTarget = { projectId: 1, connectionId: 1, place: "a", connectionPlace: "a", worktree: null, tabKey: "q", engine: "postgres" };
const UPDATE = "update t set a = 1";
const statements = (...sqls: string[]): SqlStatement[] => sqls.map((text) => ({ text, start: 0, end: text.length }));
const rows = (n: number, truncated = false): DbQueryResult => ({ columns: [{ name: "n", type: "int" }], rows: [[n]], truncated, affected: null, duration_ms: 1, in_transaction: false });

/** 答えを手で返すコアの偽物。コアと同じく、流している間に次の文が届いたら前の文を止める。重なったら、そのテストを落とす */
function open() {
  const sent: string[] = [];
  /** 送った文ごとの、トランザクションの途中のつもりか */
  const inTransaction: boolean[] = [];
  /** DB の様子（テストから変える） */
  const db = { pending: false, closed: false, cuts: 0 };
  /** 「コミットしていない」の印をそろえ直した回数 */
  let refreshed = 0;
  let live: { resolve: (r: DbQueryResult) => void; reject: (e: Error) => void } | null = null;
  const end = () => {
    const ended = live;
    live = null;
    return ended;
  };
  const port: SqlPort = {
    serial: createSerial<string>(),
    send: (_target, { sql, offset, in_transaction }) => {
      inTransaction.push(in_transaction);
      assert.equal(live, null, `前の文が終わる前に送った: ${sql}`);
      sent.push(offset === undefined ? sql : `${sql} +${offset}`);
      return new Promise((resolve, reject) => void (live = { resolve, reject }));
    },
    cancel: () => end()?.reject(new Error("止めました")),
    refreshPending: async () => void refreshed++,
    isPending: () => db.pending,
    isClosed: () => db.closed,
    cuts: () => db.cuts,
  };
  const runner = createSqlRunner(port);
  return {
    runner,
    port,
    sent,
    inTransaction,
    db,
    refreshed: () => refreshed,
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

/** 文を流し終えて、その結果を捨てた所（見ていない） */
async function evicted(...sqls: string[]) {
  const t = open();
  void t.runner.execute(target, statements(...sqls), false);
  await settle();
  for (const [i] of sqls.entries()) await t.answer(rows(i + 1, true));
  t.runner.evict();
  t.sent.length = 0;
  return t;
}

/** 捨てた 2 つの文の、1 つ目の流し直しを始めた所 */
async function restoring() {
  const t = await evicted("select 1", "select 2");
  t.runner.watch(target);
  await settle();
  assert.deepEqual(t.sent, ["select 1"]);
  return t;
}

test("execute: 1 つずつ流し、失敗した文で止めて残りは「流していない」にする", async () => {
  const t = open();
  void t.runner.execute(target, statements("select 1", "select x", "select 3"), false);
  assert.equal(t.runner.get().busy, "run");
  await settle();
  await t.answer(rows(1));
  await t.answer(new Error("x がない"));
  assert.deepEqual(t.view(), ["1", "失敗: x がない", "流していない"]);
  assert.deepEqual(t.sent, ["select 1", "select x"]);
  assert.equal(t.runner.get().shown, 1);
  assert.equal(t.runner.get().busy, null);
});

test("stop: 流している文を止め、残りは流さない", async () => {
  const t = open();
  void t.runner.execute(target, statements("select 1", "select 2"), false);
  await settle();
  t.runner.stop(target);
  await settle();
  assert.deepEqual(t.view(), ["止めた", "流していない"]);
  assert.deepEqual(t.sent, ["select 1"]);
});

test("止める・切るのが答えと入れ違っても、流さなかった文は一覧に残す", async () => {
  const t = open();
  void t.runner.execute(target, statements("select 1", UPDATE), false);
  await settle();
  // 「止める」が届く前に、文が終わっていた
  t.port.cancel = () => {};
  t.runner.stop(target);
  await t.answer(rows(1));
  assert.deepEqual([t.sent, t.view()], [["select 1"], ["1", "流していない"]]);
  assert.deepEqual([t.runner.get().busy, t.runner.get().shown], [null, 0]);
});

test("more: 読んだ行の後ろに続きを足す。失敗した・止めたら、読んだ行を残して理由を添える", async () => {
  const t = open();
  void t.runner.execute(target, statements("select 1"), false);
  await settle();
  await t.answer(rows(1, true));
  void t.runner.more(target, 0);
  await settle();
  assert.equal(t.sent.at(-1), "select 1 +1");
  await t.answer(rows(2, true));
  assert.deepEqual(t.view(), ["1,2"]);
  void t.runner.more(target, 0);
  await settle();
  await t.answer(new Error("切れました"));
  assert.equal(t.runner.get().runs[0].moreError, "切れました");
  void t.runner.more(target, 0);
  await settle();
  t.runner.stop(target);
  await settle();
  assert.deepEqual(t.view(), ["1,2"]);
  assert.equal(t.runner.get().runs[0].moreError, "止めました");
  assert.equal(t.runner.get().busy, null);
  // SQLite は止めるとトランザクションごと消えるので、「コミットしていない」の印を聞き直す（消えた変更をコミットできたように見せない）
  assert.equal(t.refreshed(), 2);
});

test("「さらに読む」の途中に「流す」を待たせて止めたら、両方を止める", async () => {
  const t = open();
  void t.runner.execute(target, statements("select 1"), false);
  await settle();
  await t.answer(rows(1, true));
  void t.runner.more(target, 0);
  await settle();
  void t.runner.execute(target, statements(UPDATE), false);
  await settle();
  t.runner.stop(target);
  await settle();
  assert.deepEqual(t.sent, ["select 1", "select 1 +1"]);
  assert.equal(t.runner.get().runs[0].moreError, "止めました");
  assert.equal(t.runner.get().busy, null);
});

test("流し直し: 見ているタブに戻ったら、捨てた読み取りの文だけを 1 つずつ流し直す", async () => {
  const t = await evicted("select 1", "insert into t values (1) returning id", "select 3");
  assert.deepEqual(t.view(), ["捨てた", "捨てた", "捨てた"]);
  t.runner.watch(target);
  await settle();
  await t.answer(rows(10));
  assert.deepEqual(t.view(), ["10", "捨てた", "捨てた"]);
  await t.answer(rows(30));
  assert.deepEqual(t.view(), ["10", "捨てた", "30"]);
  assert.deepEqual(t.sent, ["select 1", "select 3"]);
});

test("流し直しの途中の「流す」は、いまの 1 文が終わるのを待ってから送る（止められず、結果も上書きされない）", async () => {
  const t = await restoring();
  void t.runner.execute(target, statements(UPDATE), false);
  await settle();
  assert.equal(t.runner.get().busy, "run");
  // 送るまでは、前の一覧を出しておく
  assert.deepEqual(t.view(), ["捨てた", "捨てた"]);
  await t.answer(rows(10));
  assert.deepEqual(t.sent, ["select 1", UPDATE]);
  await t.answer(rows(5));
  assert.deepEqual(t.view(), ["5"]);
  assert.deepEqual(t.sent, ["select 1", UPDATE]);
  assert.equal(t.runner.get().busy, null);
});

test("待つ間に止めたら、利用者の文は送らず一覧を残す。残りの捨てた文は、タブに戻るまで流し直さない", async () => {
  const t = await restoring();
  void t.runner.execute(target, statements(UPDATE), false);
  t.runner.stop(target);
  await settle();
  assert.deepEqual(t.view(), ["止めた", "捨てた"]);
  assert.equal(t.runner.get().busy, null);
  assert.deepEqual(t.sent, ["select 1"]);
  t.runner.watch(null);
  t.runner.watch(target);
  await settle();
  assert.deepEqual(t.sent, ["select 1", "select 2"]);
});

test("流し直しの途中の「さらに読む」・「さらに読む」の途中の「流す」も、待ってから送る", async () => {
  const t = await restoring();
  await t.answer(rows(10, true));
  void t.runner.more(target, 0);
  await t.answer(rows(20));
  assert.equal(t.sent.at(-1), "select 1 +1");
  void t.runner.execute(target, statements(UPDATE), false);
  await settle();
  assert.equal(t.sent.at(-1), "select 1 +1");
  await t.answer(rows(11));
  assert.equal(t.sent.at(-1), UPDATE);
  await t.answer(rows(5));
  assert.deepEqual(t.view(), ["5"]);
});

test("コミットしていない変更がある間は流し直さず、コミットか取り消しのボタンが済んだら流し直す", async () => {
  const t = await evicted("select 1");
  t.db.pending = true;
  t.runner.watch(target);
  await settle();
  assert.deepEqual(t.sent, []);
  // 接続を切ったときも印は下りるが、それだけでは流し直さない（切った接続を、すぐつなぎ直してしまう）
  t.db.pending = false;
  await settle();
  assert.deepEqual(t.sent, []);
  t.runner.resume();
  await settle();
  assert.deepEqual(t.sent, ["select 1"]);
});

test("流す接続かつなぎ先が替わったら、前の DB の結果に「さらに読む」の行を足さない", async () => {
  const t = open();
  void t.runner.execute(target, statements("select 1"), false);
  await settle();
  await t.answer(rows(1, true));
  // 接続を替えた・同じ接続のつなぎ先を編集した
  for (const other of [{ connectionId: 2, place: "b" }, { place: "b" }]) {
    void t.runner.more({ ...target, ...other }, 0);
    await settle();
    assert.deepEqual([t.sent, t.runner.get().busy, t.view()], [["select 1"], null, ["1"]]);
  }
});

test("流し直しの途中・流している途中に接続を切ったら、続けて流し直さない", async () => {
  const t = await restoring();
  t.db.cuts++;
  await t.answer(new Error("接続が閉じました"));
  assert.deepEqual(t.view(), ["失敗: 接続が閉じました", "捨てた"]);
  assert.deepEqual(t.sent, ["select 1"]);
  // 切っていない失敗なら、残りを続ける
  const u = await restoring();
  await u.answer(new Error("表がない"));
  assert.deepEqual(u.sent, ["select 1", "select 2"]);
});

test("待つ間に接続を切ったら、利用者の文も送らない（送ると、切った接続をつなぎ直して書き込む）", async () => {
  const t = await restoring();
  void t.runner.execute(target, statements(UPDATE), false);
  await settle();
  t.db.cuts++;
  await t.answer(new Error("接続が閉じました"));
  assert.deepEqual(t.sent, ["select 1"]);
  assert.equal(t.runner.get().busy, null);
  // 待っている「さらに読む」・「すべて流す」の残りも同じ
  const u = await evicted("select 1", "select 2");
  void u.runner.execute(target, statements(UPDATE, "select 3"), false);
  await settle();
  u.db.cuts++;
  await u.answer(rows(1));
  assert.deepEqual(u.sent, [UPDATE]);
  // 切ったあとに押した文は、つなぎ直して送る
  void u.runner.execute(target, statements("select 4"), false);
  await settle();
  assert.deepEqual(u.sent, [UPDATE, "select 4"]);
});

test("裏に回ったら、いまの 1 文だけ受けて次は始めない。途中で戻れば続ける", async () => {
  const t = await restoring();
  t.runner.watch(null);
  await t.answer(rows(10));
  assert.deepEqual(t.view(), ["10", "捨てた"]);
  assert.deepEqual(t.sent, ["select 1"]);
  t.runner.watch(target);
  await settle();
  t.runner.watch(null);
  t.runner.watch(target);
  await t.answer(rows(20));
  assert.deepEqual(t.view(), ["10", "20"]);
});

test("待つ間にタブを閉じたら送らない。「すべて流す」の途中で閉じても、残りを送らない", async () => {
  const t = await restoring();
  void t.runner.execute(target, statements(UPDATE), false);
  t.db.closed = true;
  await t.answer(new Error("接続を閉じました"));
  assert.deepEqual(t.sent, ["select 1"]);
  const u = open();
  void u.runner.execute(target, statements(UPDATE, UPDATE), false);
  await settle();
  u.db.closed = true;
  await u.answer(rows(1));
  assert.deepEqual(u.sent, [UPDATE]);
});

test("部品を作り直しても、前の部品が送った文が終わるまで送らない。前の「すべて流す」は最後まで流す", async () => {
  const t = open();
  void t.runner.execute(target, statements("select 1", "select 2"), false);
  await settle();
  t.runner.dispose();
  const next = createSqlRunner(t.port);
  next.watch(target);
  void next.execute(target, statements(UPDATE), false);
  await settle();
  assert.deepEqual(t.sent, ["select 1"]);
  for (const n of [1, 2, 3]) await t.answer(rows(n));
  assert.deepEqual([...t.sent].sort(), ["select 1", "select 2", UPDATE]);
  assert.deepEqual(next.get().runs.map((r) => r.sql), [UPDATE]);
});

test("流す接続かつなぎ先が替わったら、前の DB で流して捨てた文は流し直さない", async () => {
  const t = await evicted("select 1");
  t.runner.watch({ ...target, place: "b" });
  await settle();
  assert.deepEqual(t.sent, []);
  assert.deepEqual(t.view(), ["捨てた"]);
});

test("トランザクションの途中のつもりかを添えて送る。「すべて流す」の途中で印が下りても、残りは途中のつもりで送る（外で流れると、その文だけがコミットされる）", async () => {
  const t = open();
  void t.runner.execute(target, statements("begin", UPDATE, "commit"), false);
  await settle();
  await t.answer({ ...rows(1), in_transaction: true });
  await t.answer({ ...rows(1), in_transaction: true });
  await t.answer(rows(1));
  assert.deepEqual(t.inTransaction, [false, true, true]);
  // 前の「流す」で始めたトランザクションは、画面の印で分かる
  t.db.pending = true;
  void t.runner.execute(target, statements(UPDATE), false);
  await settle();
  assert.equal(t.inTransaction.at(-1), true);
});
