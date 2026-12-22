import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "vitest";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { errcodeOf, isDamageCode, judgeCheck } from "./damage";
import { breakHeader, clearPage, sampleDb } from "./testing";

test("調べの答え: 検索の索引と、行の数の合わない索引だけなら作り直せる。ほかの行が 1 つでもあれば壊れている", () => {
  const judge = (...lines: string[]) => judgeCheck(lines, ["chat_event_search"]);
  assert.deepEqual(judge("ok"), { kind: "ok" });
  // 検索の索引の行は、SQLite の版で文が違う
  const search = { kind: "repair", searches: ["chat_event_search"], indexes: [] };
  assert.deepEqual(judge("malformed inverted index for FTS5 table main.chat_event_search"), search);
  assert.deepEqual(judge('fts5: corruption found reading blob 137438953473 from table "chat_event_search"'), search);
  assert.deepEqual(judge("wrong # of entries in index idx_a", "row 3 missing from index idx_b"), { kind: "repair", searches: [], indexes: ["idx_a", "idx_b"] });
  assert.deepEqual(judge("wrong # of entries in index idx_a", "Tree 5 page 7: btreeInitPage() returns error code 11"), { kind: "damaged" });
  assert.deepEqual(judge("fts5: corruption found reading blob 1 from table \"other\""), { kind: "damaged" });
  assert.deepEqual(judge(), { kind: "damaged" });
});

test("失敗の番号: 頭・ページ・半分に切れた DB は壊れている。開けない・ふつうの失敗は壊れではない", () => {
  const codeOf = (damage: (file: string) => void): number | null => {
    const file = path.join(tempDir(), "a.db");
    sampleDb(file).close();
    damage(file);
    try {
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        db.prepare("SELECT max(body), count(tag) FROM notes NOT INDEXED").get();
      } finally {
        db.close();
      }
      return null;
    } catch (e) {
      return errcodeOf(e);
    }
  };
  assert.equal(isDamageCode(codeOf(breakHeader)), true);
  assert.equal(isDamageCode(codeOf((f) => clearPage(f, "notes"))), true);
  assert.equal(isDamageCode(codeOf((f) => fs.truncateSync(f, Math.floor(fs.statSync(f).size / 2)))), true);
  assert.equal(isDamageCode(codeOf(() => {})), false);
  assert.equal(isDamageCode(codeOf((f) => fs.renameSync(f, `${f}.x`))), false);
  // 検索の索引の壊れ（SQLITE_CORRUPT_VTAB）も
  assert.equal(isDamageCode(267), true);
  assert.equal(isDamageCode(errcodeOf(new Error("x"))), false);
});
