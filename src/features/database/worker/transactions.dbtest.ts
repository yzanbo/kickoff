// トランザクションが利用者の知らないうちに終わる場面を、本物の PostgreSQL・MySQL・MariaDB で確かめる（npm run test:db）
import assert from "node:assert/strict";
import { describe, test } from "vitest";
import { dbServerPort, useDbServer } from "./testing/dbServer";
import { CASES } from "./testing/driverCases";

for (const c of CASES) {
  // ポートがなければ流さない（npm run test:db で流す）
  describe.skipIf(!dbServerPort(c))(c.label, () => {
    const { handler, call, sql, target, newId } = useDbServer(c);
    const postgres = c.engine === "postgres";
    /** 新しい表を作り、行の数を読む関数を返す */
    const table = async (name: string) => {
      await sql(`DROP TABLE IF EXISTS ${name}`, "setup");
      await sql(`CREATE TABLE ${name} (id integer PRIMARY KEY, a integer)`, "setup");
      return async () => Number((await sql(`SELECT count(*) FROM ${name}`, "setup")).rows[0][0]);
    };
    const settled = () => new Promise((r) => setTimeout(r, 300)); // test-rules-ignore: 本物の DB サーバーが接続を切り終えたことを外から知る API がない（db の組だけ）

    test("途中で DB が接続を切ったら、コミットは失敗にする（変更は消えている）", async () => {
      const count = await table("lost_t");
      await sql("BEGIN", "lost");
      await sql("INSERT INTO lost_t VALUES (1, 0)", "lost");
      await sql(c.terminate, "lost").catch(() => {});
      await settled();
      await assert.rejects(call("commit", { session: "lost" }), /取り消されました/);
      assert.equal(await count(), 0);
    });

    test("途中で使っていない間に切れたら、次の文を流さずに知らせる", async () => {
      const count = await table("idle_t");
      await sql("BEGIN", "idle");
      const id = Number((await sql(postgres ? "SELECT pg_backend_pid()" : "SELECT CONNECTION_ID()", "idle")).rows[0][0]);
      await sql(postgres ? `SELECT pg_terminate_backend(${id})` : `KILL ${id}`, "setup");
      await settled();
      await assert.rejects(sql("INSERT INTO idle_t VALUES (1, 0)", "idle"), /残っていません/);
      assert.equal(await count(), 0);
    });

    test("デッドロックで取り消されたら、そのことを添える（PostgreSQL は、取り消すまで失敗した途中のまま）", async () => {
      await table("dead_t");
      await sql("INSERT INTO dead_t VALUES (1, 0), (2, 0)", "setup");
      const update = (session: string, row: number) => handler.handle({ id: newId(), method: "query", params: { session, target: target(), sql: `UPDATE dead_t SET a = a + 1 WHERE id = ${row}`, max_rows: 10 } });
      for (const [session, row] of [["dead1", 1], ["dead2", 2]] as const) {
        await sql("BEGIN", session);
        assert.ok((await update(session, row)).ok);
      }
      const answers = await Promise.all([update("dead1", 2), update("dead2", 1)]);
      const failed = answers.find((a) => !a.ok);
      assert.ok(failed && !failed.ok);
      assert.match(failed.error, /deadlock/i);
      assert.equal(failed.in_transaction, postgres);
      if (!postgres) assert.match(failed.error, /残っていません/);
      for (const session of ["dead1", "dead2"]) await call("close", { session });
    });
  });
}
