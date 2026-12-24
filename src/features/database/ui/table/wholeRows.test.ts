import assert from "node:assert/strict";
import { test } from "vitest";
import type { DbLongText } from "@shared/database/types";
import { exportWhole, wholeRows, type RowsToExport } from "./wholeRows";

const long: DbLongText = { long: true, head: "長い値の頭", chars: 12_000 };
const columns = [{ name: "body", type: "text" }];
const cut: RowsToExport = { columns, rows: [["短い"], [long]] };
const whole: RowsToExport = { columns, rows: [["短い"], ["長い値の全体"]] };

test("wholeRows: 頭だけの値がなければそのまま、あれば出ている行の数だけ読み直す", async () => {
  const limits: number[] = [];
  const reread = async (limit: number) => (limits.push(limit), whole);
  const fail = () => assert.fail("失敗していない");
  assert.equal(await wholeRows(whole, reread, fail), whole);
  assert.deepEqual(limits, []);
  assert.equal(await wholeRows(cut, reread, fail), whole);
  assert.deepEqual(limits, [2]);
});

test("exportWhole: 読み直しに失敗したら、失敗を伝えて、ファイルもコピーも作らない", async () => {
  const written: string[] = [];
  const errors: unknown[] = [];
  const read = (reread: () => Promise<RowsToExport>) => () => wholeRows(cut, reread, (e) => errors.push(e));
  const lost = new Error("接続が切れました");
  await exportWhole(read(async () => Promise.reject(lost)), "csv", (text) => written.push(text));
  assert.deepEqual([written, errors], [[], [lost]]);
  await exportWhole(read(async () => whole), "json", (text) => written.push(text));
  assert.deepEqual(written.map((t) => JSON.parse(t)), [[{ body: "短い" }, { body: "長い値の全体" }]]);
});
