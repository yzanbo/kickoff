import assert from "node:assert/strict";
import { test } from "vitest";
import { trashFolderOf, trashOriginText } from "./origin";

test("trashOriginText: プロジェクトのフォルダの中はそこからの場所、外と、プロジェクトのフォルダが分からないものは元のまま。場所のないものは null", () => {
  assert.equal(trashOriginText("/repo/src/ui/a.ts", "/repo"), "src/ui/a.ts");
  assert.equal(trashOriginText("/Users/me/tmp/a.ts", "/repo"), "/Users/me/tmp/a.ts");
  // 名前の頭が同じだけのフォルダは外
  assert.equal(trashOriginText("/repo2/b.ts", "/repo"), "/repo2/b.ts");
  assert.equal(trashOriginText("/repo/a.ts", null), "/repo/a.ts");
  assert.equal(trashOriginText("/repo/a.ts", undefined), "/repo/a.ts");
  assert.equal(trashOriginText(null, "/repo"), null);
});

test("trashFolderOf: プロジェクトの中はそこからのフォルダ、外は絶対パスのフォルダ、いちばん上・場所のないものは null", () => {
  assert.equal(trashFolderOf("/repo/src/ui/a.ts", "/repo"), "src/ui");
  assert.equal(trashFolderOf("/repo/a.ts", "/repo"), null);
  assert.equal(trashFolderOf("/Users/me/tmp/a.ts", "/repo"), "/Users/me/tmp");
  assert.equal(trashFolderOf("/repo2/b.ts", "/repo"), "/repo2");
  assert.equal(trashFolderOf("/repo/docs/メモ.md", null), "/repo/docs");
  assert.equal(trashFolderOf(null, "/repo"), null);
});
