import assert from "node:assert/strict";
import { test } from "vitest";
import { fullRefOf, refTargetOf } from "./refTarget";

test("refTargetOf: コミットのブランチ・タグを、完全な名前で分ける（「origin/x」という手元のブランチも、リモートのブランチと取り違えない）", () => {
  assert.deepEqual(refTargetOf("HEAD -> refs/heads/main"), { kind: "branch", name: "main" });
  assert.deepEqual(refTargetOf("tag: refs/tags/v1.0"), { kind: "tag", name: "v1.0" });
  assert.deepEqual(refTargetOf("refs/heads/origin/x"), { kind: "branch", name: "origin/x" });
  assert.deepEqual(refTargetOf("refs/remotes/origin/x"), { kind: "remote", name: "origin/x" });
  // HEAD そのもの・リモートの HEAD・退避などはチップにしない（手元の「…/HEAD」はブランチ）
  for (const ref of ["HEAD", "refs/remotes/origin/HEAD", "refs/stash", "refs/bisect/bad"]) assert.equal(refTargetOf(ref), null);
  assert.deepEqual(refTargetOf("refs/heads/x/HEAD"), { kind: "branch", name: "x/HEAD" });
});

test("fullRefOf: git に渡す完全な名前", () => {
  assert.deepEqual(
    (["branch", "remote", "tag"] as const).map((kind) => fullRefOf({ kind, name: "origin/x" })),
    ["refs/heads/origin/x", "refs/remotes/origin/x", "refs/tags/origin/x"],
  );
});
