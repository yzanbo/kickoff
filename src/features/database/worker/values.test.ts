// セルの値（toDbValue）: 日時と大きな整数を、ずれも丸めもない文字にする。トリガーの定義の読み方（triggerHead）
import assert from "node:assert/strict";
import { test } from "vitest";
import { DB_VALUE_HEAD_CHARS } from "@shared/database/types";
import { toDbValue, triggerHead } from "./values";

test("toDbValue: 大きな整数は文字列（丸めない）、安全な範囲の整数は数", () => {
  assert.equal(toDbValue(2n ** 60n), "1152921504606846976");
  assert.equal(toDbValue(-(2n ** 60n)), "-1152921504606846976");
  assert.equal(toDbValue(42n), 42);
  assert.equal(toDbValue(BigInt(Number.MAX_SAFE_INTEGER) + 1n), "9007199254740992");
});

test("toDbValue: 日時は文字列のまま返す（ドライバが文字で渡した日時を Date にしない。Date が来ても ISO の文字）", () => {
  // pg は日付・時刻の型を文字のまま受け取る設定（postgres/conn.ts の TYPES）。その文字を作り替えない
  assert.equal(toDbValue("2026-01-02 03:04:05"), "2026-01-02 03:04:05");
  assert.equal(toDbValue("2026-01-02 03:04:05+09"), "2026-01-02 03:04:05+09");
  assert.equal(toDbValue(new Date(Date.UTC(2026, 0, 2, 3, 4, 5))), "2026-01-02T03:04:05.000Z");
  assert.equal(typeof toDbValue(new Date(Number.NaN)), "string");
});

test("toDbValue: head は長い文字を頭だけ・text は全体・all は画像の中身も", () => {
  const long = "x".repeat(DB_VALUE_HEAD_CHARS + 1);
  assert.deepEqual(toDbValue(long), { long: true, head: "x".repeat(DB_VALUE_HEAD_CHARS), chars: long.length });
  assert.equal(toDbValue(long, "text"), long);
  assert.equal(toDbValue(long, "all"), long);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const binary = { binary: true, bytes: 8, head: "89504e470d0a1a0a" };
  assert.deepEqual(toDbValue(png), binary);
  assert.deepEqual(toDbValue(png, "text"), binary);
  assert.deepEqual(toDbValue(png, "all"), { ...binary, data_url: `data:image/png;base64,${Buffer.from(png).toString("base64")}` });
});

test("triggerHead: いつと何でを読む（いつのない SQLite の定義は何でだけ・名前の中の語は読まない）", () => {
  assert.deepEqual(triggerHead("CREATE TRIGGER t BEFORE INSERT ON public.a FOR EACH ROW EXECUTE FUNCTION f()"), { timing: "BEFORE", event: "INSERT" });
  assert.deepEqual(triggerHead("CREATE TRIGGER v INSTEAD  OF update ON v BEGIN SELECT 1; END"), { timing: "INSTEAD OF", event: "UPDATE" });
  assert.deepEqual(triggerHead('CREATE TRIGGER "insert" AFTER DELETE ON a BEGIN SELECT 1; END'), { timing: "AFTER", event: "DELETE" });
  assert.deepEqual(triggerHead("CREATE TRIGGER insert_log UPDATE ON a BEGIN SELECT 1; END"), { timing: null, event: "UPDATE" });
  assert.deepEqual(triggerHead(""), { timing: null, event: null });
});
