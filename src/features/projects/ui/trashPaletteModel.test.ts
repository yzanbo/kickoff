import assert from "node:assert/strict";
import { test } from "vitest";
import { trashFolderOf, trashItemRecentRef } from "./trashPaletteModel";

test("trashItemRecentRef: id はゴミ箱の ID のまま（: があってもそのまま）で、プロジェクトは自分の欄に持つ", () => {
  assert.deepEqual(trashItemRecentRef(4, "20261213-ab:cd"), { kind: "trashItem", id: "20261213-ab:cd", projectId: 4 });
});

test("trashFolderOf: プロジェクトの中はそこからのフォルダ、外は絶対パスのフォルダ、いちばん上・場所のないものは null", () => {
  assert.equal(trashFolderOf({ origin: "/repo/src/ui/a.ts" }, "/repo"), "src/ui");
  assert.equal(trashFolderOf({ origin: "/repo/a.ts" }, "/repo"), null);
  assert.equal(trashFolderOf({ origin: "/Users/me/tmp/a.ts" }, "/repo"), "/Users/me/tmp");
  // 名前の頭が同じだけのよそのフォルダは、プロジェクトの中と見なさない（絶対パスのまま）
  assert.equal(trashFolderOf({ origin: "/repo2/b.ts" }, "/repo"), "/repo2");
  assert.equal(trashFolderOf({ origin: null }, "/repo"), null);
});
