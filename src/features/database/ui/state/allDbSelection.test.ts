import assert from "node:assert/strict";
import { test } from "vitest";
import { ALL_DB_ROUTE, allDbSelectedText, isAllDbRoute, isSelectedConnection, parseAllDbSelected } from "./allDbSelection";

test("全 DB の開いている接続: 「プロジェクト:接続」で覚え、読めない形は null。同じプロジェクトと接続だけを開いているとみなす", () => {
  const s = { projectId: 3, connectionId: 12 };
  assert.equal(allDbSelectedText(s), "3:12");
  assert.deepEqual(parseAllDbSelected("3:12"), s);
  for (const bad of ["", "3", "3:", "a:1", "3:12:1"]) assert.equal(parseAllDbSelected(bad), null);
  assert.equal(isSelectedConnection(s, 3, 12), true);
  assert.equal(isSelectedConnection(s, 9, 12), false);
  assert.equal(isSelectedConnection(null, 3, 12), false);
});

test("全 DB の行き先: #/db の「全」の画面だけ", () => {
  assert.equal(isAllDbRoute(ALL_DB_ROUTE), true);
  assert.equal(isAllDbRoute({ name: "allView", id: "notes" }), false);
});
