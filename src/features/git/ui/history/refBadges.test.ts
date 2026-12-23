import assert from "node:assert/strict";
import { test } from "vitest";
import type { GitRefs } from "@shared/git/types";
import { refBadgesOf, remoteNameIn } from "./refBadges";

const known: GitRefs = {
  branches: [
    { name: "main", hash: "a", current: true, upstream: "origin/main", ahead: 0, behind: 0, worktree: null },
    { name: "feature/x", hash: "a", current: false, upstream: null, ahead: 0, behind: 0, worktree: null },
    { name: "dev", hash: "a", current: false, upstream: "upstream/develop", ahead: 0, behind: 0, worktree: null },
  ],
  remotes: [
    { name: "origin", github: true, branches: [{ name: "origin/main", hash: "a" }, { name: "origin/feature/x", hash: "a" }, { name: "origin/dev", hash: "a" }] },
    { name: "upstream", github: false, branches: [{ name: "upstream/develop", hash: "a" }] },
  ],
  tags: [],
  stashes: [],
};

const summary = (refs: string[]) =>
  refBadgesOf(refs, known).map((b) => `${b.head ? "*" : ""}${b.target.kind}:${b.target.name}[${b.remotes.map((r) => `${r.name}${r.github ? "(gh)" : ""}`).join(",")}]`);

test("refBadgesOf: 手元のブランチは、同じコミットの追いかけ先のリモートのブランチをまとめて、リモートのマークを添える", () => {
  assert.deepEqual(summary(["HEAD -> refs/heads/main", "refs/remotes/origin/main", "tag: refs/tags/v1"]), ["*branch:main[origin(gh)]", "tag:v1[]"]);
  // 追いかけ先がなければ、同じ名前のリモートのブランチをまとめる
  assert.deepEqual(summary(["refs/heads/feature/x", "refs/remotes/origin/feature/x"]), ["branch:feature/x[origin(gh)]"]);
  // 追いかけ先があれば、それだけをまとめる（同じ名前でも、追いかけていないリモートは別のチップ）
  assert.deepEqual(summary(["refs/heads/dev", "refs/remotes/origin/dev", "refs/remotes/upstream/develop"]), ["branch:dev[upstream]", "remote:origin/dev[origin(gh)]"]);
  // まとめたリモートは、右クリックでそのリモートのブランチのメニューを開けるよう、ブランチの名前も持つ
  assert.deepEqual(
    refBadgesOf(["refs/heads/dev", "refs/remotes/upstream/develop"], known)[0].remotes.map((r) => r.branch),
    ["upstream/develop"],
  );
});

test("リモートの名前: 名前に「/」が入るリモートは、一覧の長いものから当てる（チップをまとめるときも同じ）。一覧になければ「/」の前", () => {
  const slashed: GitRefs = { ...known, remotes: [{ name: "team", github: true, branches: [] }, { name: "team/x", github: false, branches: [{ name: "team/x/feature/x", hash: "a" }] }] };
  assert.deepEqual(["team/x/main", "team/main", "gone/main"].map((name) => remoteNameIn(name, slashed)), ["team/x", "team", "gone"]);
  assert.deepEqual(refBadgesOf(["refs/heads/feature/x", "refs/remotes/team/x/feature/x"], slashed).map((b) => b.remotes), [[{ name: "team/x", branch: "team/x/feature/x", github: false }]]);
});

test("refBadgesOf: 手元のブランチがないリモートのブランチは、それだけでチップにする。HEAD そのものはチップにしない", () => {
  assert.deepEqual(summary(["refs/remotes/origin/main", "refs/remotes/origin/HEAD"]), ["remote:origin/main[origin(gh)]"]);
  // 一覧がまだなければ、「/」の前を remote にして GitHub かは分からない（雲のマーク）
  assert.deepEqual(
    refBadgesOf(["refs/remotes/origin/main"], undefined).map((b) => b.remotes),
    [[{ name: "origin", branch: "origin/main", github: false }]],
  );
});

test("refBadgesOf: 「origin/x」という手元のブランチとリモートのブランチが同じコミットにあっても、別のチップにする（説明は短い名前のまま）", () => {
  const badges = refBadgesOf(["HEAD -> refs/heads/main", "refs/heads/origin/x", "refs/remotes/origin/x", "tag: refs/tags/v1"], known);
  assert.deepEqual(badges.map((b) => [b.target.kind, b.ref, b.title]), [
    ["branch", "refs/heads/main", "HEAD -> main"],
    ["branch", "refs/heads/origin/x", "origin/x"],
    ["remote", "refs/remotes/origin/x", "origin/x"],
    ["tag", "refs/tags/v1", "tag: v1"],
  ]);
});
