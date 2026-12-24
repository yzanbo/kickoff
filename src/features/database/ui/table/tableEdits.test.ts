import assert from "node:assert/strict";
import { test } from "vitest";
import type { DbColumnInfo, DbValue } from "@shared/database/types";
import { addInserts, buildEdits, displayRows, editableText, editCounts, editsAfterSave, keyValuesOf, NO_EDITS, removeInsert, revertCell, rowKey, saveRefusal, setCell, setInsertCell, shownPlaceOf, toggleDelete } from "./tableEdits";

const cols: DbColumnInfo[] = [
  { name: "id", type: "integer" },
  { name: "name", type: "text" },
  { name: "blob", type: "blob" },
];
const bin = { binary: true as const, bytes: 2, head: "0102" };
const rows: DbValue[][] = [
  [1, "a", null],
  [2, null, bin],
];

test("rowKey: キーの列の値の並び。キーがない・バイナリなら null", () => {
  assert.equal(rowKey(cols, rows[0], ["id"]), "[1]");
  assert.equal(rowKey(cols, rows[1], ["id", "name"]), "[2,null]");
  assert.equal(rowKey(cols, rows[1], ["blob"]), null);
  assert.equal(rowKey(cols, rows[0], null), null);
  assert.equal(rowKey(cols, rows[0], ["nope"]), null);
});

test("editableText: NULL は空、バイナリは書き換えられない", () => {
  assert.equal(editableText(null), "");
  assert.equal(editableText(3.5), "3.5");
  assert.equal(editableText(true), "true");
  assert.equal(editableText(bin), null);
});

test("setCell / revertCell: 読んだ値に戻したら変更を消す", () => {
  let e = setCell(NO_EDITS, "[1]", "name", "b", "a");
  assert.deepEqual(e.changes, { "[1]": { name: "b" } });
  e = setCell(e, "[1]", "name", "a", "a");
  assert.deepEqual(e.changes, {});
  e = setCell(e, "[2]", "name", "", null);
  assert.deepEqual(e.changes, { "[2]": { name: "" } });
  assert.deepEqual(setCell(e, "[2]", "name", null, null).changes, {});
  assert.deepEqual(setCell(NO_EDITS, "[1]", "id", "1", 1).changes, {});
  assert.deepEqual(revertCell(e, "[2]", "name").changes, {});
  assert.equal(revertCell(e, "[9]", "name"), e);
});

test("buildEdits: 消す → 書き換える（消す行は送らない）→ 足す。数も同じ決まり", () => {
  let e = setCell(NO_EDITS, "[1]", "name", "x", "a");
  e = setCell(e, "[2]", "name", "y", null);
  e = toggleDelete(e, "[2]");
  e = addInserts(e, [{ name: "new" }, {}]);
  e = setInsertCell(e, 2, "id", "10");
  assert.deepEqual(buildEdits(e, ["id"]), [
    { kind: "delete", key: { id: 2 } },
    { kind: "update", key: { id: 1 }, values: { name: "x" } },
    { kind: "insert", values: { name: "new" } },
    { kind: "insert", values: { id: "10" } },
  ]);
  assert.deepEqual(editCounts(e), { updates: 1, inserts: 2, deletes: 1, total: 4 });
  assert.deepEqual(toggleDelete(e, "[2]").deletes, []);
  assert.deepEqual(
    removeInsert(e, 1).inserts.map((r) => r.id),
    [2],
  );
  assert.deepEqual(setInsertCell(e, 2, "id", undefined).inserts[1].values, {});
  assert.throws(() => buildEdits(e, null), /キー/);
});

test("displayRows: 書き換えを重ね、足す行を後ろに。行とセルの様子", () => {
  let e = setCell(NO_EDITS, "[1]", "name", "x", "a");
  e = toggleDelete(e, "[2]");
  e = addInserts(e, [{ name: "n" }]);
  const d = displayRows(cols, rows, ["id"], e);
  assert.deepEqual(d.rows, [[1, "x", null], [2, null, bin], [null, "n", null]]);
  assert.deepEqual(d.keys, ["[1]", "[2]", null]);
  assert.deepEqual(d.insertIds, [null, null, 1]);
  assert.deepEqual([0, 1, 2].map(d.rowState), [null, "deleted", "added"]);
  assert.deepEqual([d.cellState(0, 1), d.cellState(0, 0), d.cellState(2, 0), d.cellState(2, 1)], ["changed", null, "default", "changed"]);
  // 何も変えていなければ読んだ行をそのまま
  assert.equal(displayRows(cols, rows, null, NO_EDITS).rows[0], rows[0]);
});

test("keyValuesOf: キーの列の値の並び。キーの列がない・行にない・バイナリなら null", () => {
  assert.deepEqual(keyValuesOf(cols, [1, null, null], ["id", "name"]), [1, null]);
  assert.equal(keyValuesOf(cols, [1, "a", bin], ["blob"]), null);
  assert.equal(keyValuesOf(cols, [1, "a", null], ["nope"]), null);
  assert.equal(keyValuesOf(cols, [1, "a", null], null), null);
});

test("editsAfterSave: 保存している間に書き足した分だけを残す。保存で足した行に書き足した分は、残さずに数を返す", () => {
  let saved = setCell(NO_EDITS, "[1]", "name", "x", "a");
  saved = addInserts(toggleDelete(saved, "[3]"), [{ name: "新しい行" }]);
  assert.deepEqual(editsAfterSave(saved, saved), { left: NO_EDITS, missed: 0 });
  // 同じセルの書き直し・別のセル・別の行の削除・新しく足した行は残る。消した行の書き換えは残さない
  let now = setCell(saved, "[1]", "name", "xy", "a");
  now = setCell(setCell(now, "[2]", "name", "z", null), "[3]", "name", "gone", "c");
  now = addInserts(toggleDelete(now, "[4]"), [{ name: "もう 1 行" }]);
  const { left, missed } = editsAfterSave(saved, now);
  assert.deepEqual(left, { changes: { "[1]": { name: "xy" }, "[2]": { name: "z" } }, deletes: ["[4]"], inserts: [{ id: 2, values: { name: "もう 1 行" } }] });
  assert.equal(missed, 0);
  assert.equal(editsAfterSave(saved, setInsertCell(saved, 1, "name", "書き直した")).missed, 1);
});

test("saveRefusal: 変更を書いた DB と違う DB には保存しない（つなぎ先を戻せば保存できる）。読み取り専用・多すぎる変更も断る", () => {
  const ok = { count: 1, locked: false, writtenAt: "A", place: "A" };
  assert.equal(saveRefusal(ok), null);
  assert.match(saveRefusal({ ...ok, place: "B" }) ?? "", /つなぎ先を元に戻す/);
  assert.match(saveRefusal({ ...ok, locked: true }) ?? "", /読み取り専用/);
  assert.match(saveRefusal({ ...ok, count: 10_001 }) ?? "", /10,000 件まで/);
});

test("shownPlaceOf: 前の DB の行か列が出ている間は前の DB のもの（つなぎ先を編集して読み直す間に書いた変更を、新しい DB に保存しない）", () => {
  assert.equal(shownPlaceOf("B", ["A", "A"]), "A");
  assert.equal(shownPlaceOf("B", ["B", "A"]), "A");
  assert.equal(shownPlaceOf("B", ["B", "B"]), "B");
  // まだ届いていないものは、これから読むので見ない
  assert.equal(shownPlaceOf("B", ["B", undefined]), "B");
});
