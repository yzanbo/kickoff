import assert from "node:assert/strict";
import { test } from "vitest";
import { parseTaskRefTarget, taskRefTarget } from "./refs";

test("タスクの参考資料の先: 同じプロジェクトは番号、ほかのプロジェクトは「プロジェクト ID:番号」で読む", () => {
  assert.deepEqual(parseTaskRefTarget("63"), { projectId: null, number: 63 });
  assert.deepEqual(parseTaskRefTarget(" 0063 "), { projectId: null, number: 63 });
  assert.deepEqual(parseTaskRefTarget("5:63"), { projectId: 5, number: 63 });
  for (const bad of ["", "0", "5:0", "0:3", "1e1", "-1", "a:3", "5:", ":3", "5:6:7", "5: 6"]) assert.equal(parseTaskRefTarget(bad), null, bad);
});

test("タスクの参考資料の先を書く: 参考資料を持つタスクと同じプロジェクトなら番号だけ", () => {
  assert.equal(taskRefTarget(1, 63, 1), "63");
  assert.equal(taskRefTarget(5, 63, 1), "5:63");
  assert.deepEqual(parseTaskRefTarget(taskRefTarget(5, 7, 1)), { projectId: 5, number: 7 });
});
