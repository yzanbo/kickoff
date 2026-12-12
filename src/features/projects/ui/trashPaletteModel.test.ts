import assert from "node:assert/strict";
import { test } from "vitest";
import { trashFolderOf, trashIdOf, trashItemRecentRef } from "./trashPaletteModel";

test("trashItemRecentRef・trashIdOf: ゴミ箱の ID をプロジェクトの後ろに入れて読み戻す（ID に : があっても）", () => {
  const ref = trashItemRecentRef(4, "20261213-ab:cd");
  assert.deepEqual(ref, { kind: "trashItem", id: "4:20261213-ab:cd", projectId: 4 });
  assert.equal(trashIdOf(ref), "20261213-ab:cd");
});

test("trashFolderOf: プロジェクトの中はそこからのフォルダ、外は絶対パスのフォルダ、いちばん上・場所のないものは null", () => {
  assert.equal(trashFolderOf({ origin: "/repo/src/ui/a.ts" }, "/repo"), "src/ui");
  assert.equal(trashFolderOf({ origin: "/repo/a.ts" }, "/repo"), null);
  assert.equal(trashFolderOf({ origin: "/Users/me/tmp/a.ts" }, "/repo"), "/Users/me/tmp");
  // 名前の頭が同じだけのよそのフォルダは、プロジェクトの中と見なさない（絶対パスのまま）
  assert.equal(trashFolderOf({ origin: "/repo2/b.ts" }, "/repo"), "/repo2");
  assert.equal(trashFolderOf({ origin: null }, "/repo"), null);
});
