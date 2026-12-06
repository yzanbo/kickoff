import assert from "node:assert/strict";
import { test } from "vitest";
import { cellCopyText, cellKind, cellText, connectionScope, durationLabel, estimatedRowsLabel, nextSort, objectPathLabel } from "./dbFormat";

test("cellText / cellKind: NULL・バイナリの表示・数・文字", () => {
  assert.equal(cellText(null), "NULL");
  assert.equal(cellText({ binary: true, bytes: 12 * 1024, head: "00" }), "バイナリ 12.0 KB");
  assert.equal(cellText(true), "true");
  assert.equal(cellText(3), "3");
  assert.equal(cellKind(null), "null");
  assert.equal(cellKind({ binary: true, bytes: 1, head: "" }), "binary");
  assert.equal(cellText({ long: true, head: "ab", chars: 20_000 }), "ab…");
  assert.equal(cellKind({ long: true, head: "ab", chars: 20_000 }), "text");
  assert.equal(cellKind(1.5), "number");
  assert.equal(cellKind("a"), "text");
  // 空文字は NULL と見分ける表示
  assert.equal(cellText(""), "（空文字）");
  assert.equal(cellKind(""), "empty");
});

test("cellCopyText: 値の文を写す（NULL・空文字は空。バイナリ・長い文字は頭しかないので写さない）", () => {
  assert.equal(cellCopyText("a"), "a");
  assert.equal(cellCopyText(3), "3");
  assert.equal(cellCopyText(true), "true");
  assert.equal(cellCopyText(null), "");
  assert.equal(cellCopyText(""), "");
  assert.equal(cellCopyText({ binary: true, bytes: 2, head: "0102" }), null);
  assert.equal(cellCopyText({ long: true, head: "ab", chars: 20_000 }), null);
});

test("connectionScope: SQLite はファイル、ほかはユーザー@ホスト:ポート/DB（ないものは省く）", () => {
  const base = { host: null, port: null, database: null, username: null, file_path: null };
  assert.equal(connectionScope({ ...base, engine: "sqlite", file_path: "db/dev.sqlite3" }), "db/dev.sqlite3");
  assert.equal(connectionScope({ ...base, engine: "postgres", host: "h", port: 5432, database: "app", username: "u" }), "u@h:5432/app");
  assert.equal(connectionScope({ ...base, engine: "mysql", host: "h" }), "h");
});

test("nextSort: 昇順 → 降順 → なし、ほかの列は昇順から", () => {
  assert.deepEqual(nextSort([], "a"), [{ column: "a", desc: false }]);
  assert.deepEqual(nextSort([{ column: "a", desc: false }], "a"), [{ column: "a", desc: true }]);
  assert.deepEqual(nextSort([{ column: "a", desc: true }], "a"), []);
  assert.deepEqual(nextSort([{ column: "a", desc: true }], "b"), [{ column: "b", desc: false }]);
});

test("nextSort: ⇧ で足す（入っていない列は後ろに昇順、入っている列は 昇順 → 降順 → 外す）", () => {
  const a = { column: "a", desc: false };
  assert.deepEqual(nextSort([a], "b", true), [a, { column: "b", desc: false }]);
  assert.deepEqual(nextSort([a, { column: "b", desc: false }], "b", true), [a, { column: "b", desc: true }]);
  assert.deepEqual(nextSort([a, { column: "b", desc: true }], "b", true), [a]);
  assert.deepEqual(nextSort([], "a", true), [a]);
  // ⇧ なしで押すと、その列だけに戻す
  assert.deepEqual(nextSort([a, { column: "b", desc: true }], "b"), [{ column: "b", desc: false }]);
});

test("objectPathLabel: あるものだけを . でつなぐ", () => {
  assert.equal(objectPathLabel({ database: "app", schema: "public" }, "users"), "app.public.users");
  assert.equal(objectPathLabel({ database: "main", schema: null }, "t"), "main.t");
  assert.equal(objectPathLabel({ database: null, schema: null }), "");
});

test("estimatedRowsLabel: 万・億で短く。統計がない・負の数は null", () => {
  assert.equal(estimatedRowsLabel(0), "0行");
  assert.equal(estimatedRowsLabel(950), "950行");
  assert.equal(estimatedRowsLabel(12_345), "1.2万行");
  assert.equal(estimatedRowsLabel(250_000_000), "2.5億行");
  assert.equal(estimatedRowsLabel(null), null);
  assert.equal(estimatedRowsLabel(undefined), null);
  assert.equal(estimatedRowsLabel(-1), null);
});

test("durationLabel: 小数 1 桁まで・桁区切り", () => {
  assert.equal(durationLabel(0.04), "0 ms");
  assert.equal(durationLabel(12.345), "12.3 ms");
  assert.equal(durationLabel(1204), "1,204 ms");
});
