import assert from "node:assert/strict";
import { test } from "vitest";
import {
  doneFoldKey,
  findingRowFoldKey,
  reviewRoundFoldKey,
  reviewSpecialFoldKey,
  stepListFoldKey,
  stepRowFoldKey,
  viewpointRowFoldKey,
} from "./taskFoldKeys";

test("タスク詳細の開閉キーはプロジェクト・タスク・回・リスト・各行で独立して衝突しない", () => {
  const keys = [
    stepListFoldKey(2, 10, "list-1"),
    stepListFoldKey(1, 10, "list-1"),
    stepListFoldKey(1, 10, "list-2"),
    stepListFoldKey(1, 10, "new"),
    stepRowFoldKey(1, 10, 101),
    stepRowFoldKey(1, 10, 102),
    viewpointRowFoldKey(1, 10, 101),
    reviewRoundFoldKey(1, 10, "impl", 1),
    reviewRoundFoldKey(1, 10, "impl", 2),
    reviewRoundFoldKey(1, 10, "spec", 1),
    reviewSpecialFoldKey(1, 10, "spec", "manual"),
    reviewSpecialFoldKey(1, 10, "impl", "manual"),
    reviewSpecialFoldKey(1, 10, "impl", "legacy-files"),
    findingRowFoldKey(1, 10, "rev-1", 5),
    findingRowFoldKey(1, 10, "rev-2", 5),
    findingRowFoldKey(1, 10, "manual", 5),
    doneFoldKey(1, 10, "findings", "rev-impl-1:code"),
    doneFoldKey(1, 10, "findings", "rev-impl-1:spec"),
    doneFoldKey(1, 10, "viewpoints", "rev-impl-1:code"),
    doneFoldKey(1, 10, "steps", "list-1"),
  ];
  assert.equal(new Set(keys).size, keys.length);
});
