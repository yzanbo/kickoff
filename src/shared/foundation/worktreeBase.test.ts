import assert from "node:assert/strict";
import { test } from "vitest";
import { caseTwinOf } from "./worktreeBase";

test("大文字・小文字だけ違うブランチを見つける（「/」の前だけが違うときも。同じ名前・同じフォルダがもうあれば違うものとして扱わない）", () => {
  const branches = ["main", "feat/a", "Docs/x", "docs/y"];
  assert.equal(caseTwinOf("Main", branches), "main");
  assert.equal(caseTwinOf("feat/A", branches), "feat/a");
  assert.equal(caseTwinOf("Feat/b", branches), "feat/a");
  assert.equal(caseTwinOf("MAIN/x", branches), "main");
  for (const free of ["main", "feat/a", "feat/b", "docs/z", "mainly", "Feature/a"]) assert.equal(caseTwinOf(free, branches), null, free);
});
