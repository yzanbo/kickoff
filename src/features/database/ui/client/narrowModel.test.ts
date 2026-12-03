import assert from "node:assert/strict";
import { test } from "vitest";
import { DB_MAIN_KEEP, dbClientLayout } from "./narrowModel";

test("dbClientLayout: ツールパネル・チャットの右の欄・別ウィンドウは 720px 未満で一覧を重ね、中身も狭い形にする（一覧の幅によらない）", () => {
  for (const kind of ["side", "window", "chat"] as const) {
    assert.deepEqual(dbClientLayout(kind, 714, 260), { overlayList: true, compact: true });
    assert.deepEqual(dbClientLayout(kind, 720, 400), { overlayList: false, compact: false });
  }
});

test("dbClientLayout: 全 DB の右は、左の一覧のいまの幅の横に中身の幅が残らないときだけ一覧を重ねる（中身の狭い形は 720px 未満のまま）", () => {
  const all = "all";
  // 714px なら既定の一覧の幅（260）で並べる
  assert.deepEqual(dbClientLayout(all, 714, 260), { overlayList: false, compact: true });
  assert.deepEqual(dbClientLayout(all, 260 + DB_MAIN_KEEP - 1, 260), { overlayList: true, compact: true });
  // 一覧を広げていれば、そのぶん早く重ねる
  assert.deepEqual(dbClientLayout(all, 714, 400), { overlayList: true, compact: true });
  assert.deepEqual(dbClientLayout(all, 900, 260), { overlayList: false, compact: false });
});

test("dbClientLayout: まだ測れていない・隠れて幅 0 のときは広いとみなす", () => {
  assert.deepEqual(dbClientLayout("all", 0, 260), { overlayList: false, compact: false });
  assert.deepEqual(dbClientLayout("side", 0, 260), { overlayList: false, compact: false });
});
