import assert from "node:assert/strict";
import { test } from "vitest";
import { caseTwinOf, unusedBranch } from "./worktreeBase";

test("大文字・小文字だけ違うブランチを見つける（「/」の前だけが違うときも。同じ名前・同じフォルダがもうあれば違うものとして扱わない）", () => {
  const branches = ["main", "feat/a", "Docs/x", "docs/y"];
  assert.equal(caseTwinOf("Main", branches), "main");
  assert.equal(caseTwinOf("feat/A", branches), "feat/a");
  assert.equal(caseTwinOf("Feat/b", branches), "feat/a");
  assert.equal(caseTwinOf("MAIN/x", branches), "main");
  for (const free of ["main", "feat/a", "feat/b", "docs/z", "mainly", "Feature/a"]) assert.equal(caseTwinOf(free, branches), null, free);
});

test("使っている名前なら -2・-3 を付ける（大文字・小文字だけ違う名前も使っているとみなす）", () => {
  assert.equal(unusedBranch("task/0095-chat", ["main", null]), "task/0095-chat");
  assert.equal(unusedBranch("task/0095-chat", ["task/0095-chat"]), "task/0095-chat-2");
  assert.equal(unusedBranch("task/0095-chat", ["task/0095-chat", "task/0095-chat-2"]), "task/0095-chat-3");
  assert.equal(unusedBranch("fix/login", ["Fix/Login"]), "fix/login-2");
});
