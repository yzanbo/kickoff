import assert from "node:assert/strict";
import { test } from "vitest";
import { pickOf, withPick } from "./boardPicks";

test("ボードごとの値: 別のプロジェクト・全プロジェクトのボードには残らず、戻れば元の値のまま", () => {
  const picks = withPick({}, 1, "下書き");
  assert.deepEqual([pickOf(picks, 1), pickOf(picks, 2), pickOf(picks, undefined)], ["下書き", undefined, undefined]);
  const both = withPick(picks, undefined, "共通");
  assert.deepEqual([pickOf(both, 1), pickOf(both, undefined)], ["下書き", "共通"]);
  assert.equal(pickOf(withPick(both, 1, ""), 1), "");
});
