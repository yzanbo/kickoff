import assert from "node:assert/strict";
import { test } from "vitest";
import { requestAt } from "./requestAt";

const inWorktree = { kind: "file", path: "a.ts", worktree: "/wt" } as const;
const inMain = { kind: "file", path: "a.ts" } as const;

test("作業場所に付く画面への頼み: 確かめている間（何も見せていない・前の作業場所を見せている）は渡さず、その作業場所を見せたら渡す", () => {
  assert.equal(requestAt(true, inWorktree, undefined), undefined);
  assert.equal(requestAt(true, inWorktree, null), undefined);
  assert.equal(requestAt(true, inWorktree, "/other"), undefined);
  assert.equal(requestAt(true, inWorktree, "/wt"), inWorktree);
  assert.equal(requestAt(true, inMain, undefined), undefined);
  assert.equal(requestAt(true, inMain, null), inMain);
  assert.equal(requestAt(true, undefined, null), undefined);
});

test("作業場所に付かない画面へは、見ている作業場所によらず渡す", () => {
  assert.equal(requestAt(false, inWorktree, null), inWorktree);
});
