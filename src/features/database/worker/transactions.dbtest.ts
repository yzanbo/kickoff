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

    test("失敗した途中のコミット: PostgreSQL は取り消すので失敗にする。ほかは、失敗した文だけが取り消されて残りをコミットする", async () => {
      const count = await table("fail_t");
      for (const how of ["ボタン", "COMMIT"]) {
        await sql("DELETE FROM fail_t", "setup");
        await sql("BEGIN", "fail");
        await sql("INSERT INTO fail_t VALUES (1, 0)", "fail");
        await assert.rejects(sql("INSERT INTO fail_t VALUES (1, 0)", "fail"), /duplicate/i);
        const commit = how === "ボタン" ? call("commit", { session: "fail" }) : sql("COMMIT", "fail");
        if (postgres) await assert.rejects(commit, /コミットできませんでした[\s\S]*残っていません/);
        else assert.equal((await commit).in_transaction, false);
        assert.equal(await count(), postgres ? 0 : 1);
      }
    });

    test.skipIf(!postgres)("遅らせた制約: 自動のコミットの失敗は文の失敗に、［コミット］の失敗はトランザクションの終わりにする", async () => {
      await sql("DROP TABLE IF EXISTS child_t", "setup");
      const count = await table("parent_t");
      await sql("CREATE TABLE child_t (id integer REFERENCES parent_t DEFERRABLE INITIALLY DEFERRED)", "setup");
      await assert.rejects(sql("INSERT INTO child_t VALUES (1)", "defer"), /foreign key/i);
      await sql("BEGIN", "defer");
      await sql("INSERT INTO child_t VALUES (1)", "defer");
      const commit = await handler.handle({ id: newId(), method: "commit", params: { session: "defer" } });
      assert.match(commit.ok ? "" : commit.error, /foreign key[\s\S]*残っていません/i);
      assert.equal(!commit.ok && commit.in_transaction, false);
      await sql("INSERT INTO parent_t VALUES (1, 0)", "defer");
      assert.equal(await count(), 1);
    });

    test.skipIf(!postgres)("COPY: データのやり取りが要る文は、理由を添えて失敗にする（ワーカーを落とすと、ほかのタブの変更も消える）", async () => {
      const count = await table("copy_t");
      await sql("BEGIN", "keep");
      await sql("INSERT INTO copy_t VALUES (1, 0)", "keep");
      await assert.rejects(sql("COPY copy_t FROM STDIN", "copy"), /COPY … FROM STDIN のデータは送れません/);
      await assert.rejects(sql("COPY copy_t TO STDOUT", "copy"), /COPY … TO STDOUT の中身は受け取れません/);
      // 失敗のあとも、同じ接続で次の文が流れる
      assert.deepEqual((await sql("SELECT 1", "copy")).rows, [[1]]);
      assert.equal((await call("commit", { session: "keep" })).in_transaction, false);
      assert.equal(await count(), 1);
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
