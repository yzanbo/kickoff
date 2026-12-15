import assert from "node:assert/strict";
import { test } from "vitest";
import {
  findingRowFoldKey,
  implRoundFoldKey,
  reviewRoundFoldKey,
  reviewSpecialFoldKey,
  stepListFoldKey,
  stepRowFoldKey,
  taskSectionFoldKey,
} from "./taskFoldKeys";

test("タスク詳細の開閉キーはプロジェクト・タスク・欄・回・リスト・各行で独立して衝突しない", () => {
  const keys = [
    taskSectionFoldKey(1, 10, "steps"),
    taskSectionFoldKey(1, 10, "reviews"),
    taskSectionFoldKey(1, 10, "github"),
    taskSectionFoldKey(2, 10, "steps"),
    implRoundFoldKey(1, 10, 1),
    implRoundFoldKey(1, 10, 2),
    stepListFoldKey(1, 10, 1, "run"),
    stepListFoldKey(1, 10, 1, "review"),
    stepRowFoldKey(1, 10, 101),
    stepRowFoldKey(1, 10, 102),
    reviewRoundFoldKey(1, 10, 1),
    reviewRoundFoldKey(1, 10, 2),
    reviewSpecialFoldKey(1, 10, "manual"),
    reviewSpecialFoldKey(1, 10, "legacy-files"),
    findingRowFoldKey(1, 10, "rev-1", 5),
    findingRowFoldKey(1, 10, "rev-2", 5),
    findingRowFoldKey(1, 10, "manual", 5),
  ];
  assert.equal(new Set(keys).size, keys.length);
});
