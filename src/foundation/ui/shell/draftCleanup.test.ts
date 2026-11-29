import assert from "node:assert/strict";
import { test } from "vitest";
import { ownedByProject } from "./draftCleanup";

test("ownedByProject: 「プロジェクト」か「プロジェクト:…」の ID だけ（番号の頭が同じ別のプロジェクトは含めない）", () => {
  assert.equal(ownedByProject("12", 12), true);
  assert.equal(ownedByProject("12:pre", 12), true);
  assert.equal(ownedByProject("12:/work/tree", 12), true);
  assert.equal(ownedByProject("123:pre", 12), false);
  assert.equal(ownedByProject("all:pre", 12), false);
});
