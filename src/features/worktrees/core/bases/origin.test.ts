import assert from "node:assert/strict";
import path from "node:path";
import { test } from "vitest";
import type { WorktreeBase } from "@shared/foundation/worktreeBase";
import { Conflict, Invalid } from "@/foundation/core/errors";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { addWorktree } from "@/features/worktrees/core/create";
import { worktreeOriginOf, type OriginRequest } from "./origin";

const branchBase = (name: string): WorktreeBase => ({ kind: "branch", ref: `refs/heads/${name}` });

/** main（1 コミット）と、その先に 1 コミット進んだ base。いまは main */
function repoWithBase() {
  const { dir } = gitRepo({ dir: path.join(tempDir({ real: true }), "app"), files: { "a.txt": "a\n" } });
  const git = gitIn(dir);
  git("branch", "-M", "main");
  git("checkout", "-q", "-b", "base");
  git("commit", "-q", "--allow-empty", "-m", "base");
  git("checkout", "-q", "main");
  return { dir, git, sha: (ref: string) => git("rev-parse", ref).toString().trim() };
}

/** 頼まれた元で、ワークツリーを作る（WorktreeService.create と同じ 2 つの手順） */
async function make(repo: string, branch: string, base: WorktreeBase | null, recorded: OriginRequest["recorded"] = null) {
  return addWorktree(repo, branch, { origin: await worktreeOriginOf(repo, branch, { base, fromDir: repo, recorded }) });
}

test("選んだ元のブランチから作り、元を追いかけない（利用者の設定が「いつも追いかける」でも）", async () => {
  const { dir, git, sha } = repoWithBase();
  git("config", "branch.autoSetupMerge", "always");
  assert.equal((await make(dir, "feat/x", branchBase("base"))).how, "branched");
  assert.equal(sha("refs/heads/feat/x"), sha("refs/heads/base"));
  assert.equal(git("for-each-ref", "--format=%(upstream)", "refs/heads/feat/x").toString().trim(), "");
});

test("新しいブランチだけを頼まれたら、もうあるブランチは、元が同じでも・元を決めたあとにできても使わない", async () => {
  const { dir, git } = repoWithBase();
  const origin = await worktreeOriginOf(dir, "feat/x", { base: branchBase("base"), fromDir: dir, onlyNew: true, recorded: null });
  git("branch", "feat/x", "base");
  for (const base of [branchBase("base"), null]) await assert.rejects(worktreeOriginOf(dir, "feat/x", { base, fromDir: dir, onlyNew: true, recorded: null }), /同じ名前のブランチ「feat\/x」がもうあります/);
  await assert.rejects(addWorktree(dir, "feat/x", { origin, onlyNew: true }), Conflict);
});

test("元を決めてから作るまでの間に、ブランチができた・消えたら、違う中身で作らずに断る", async () => {
  const { dir, git } = repoWithBase();
  const fresh = await worktreeOriginOf(dir, "feat/x", { base: branchBase("base"), fromDir: dir, recorded: null });
  git("branch", "feat/x", "main");
  await assert.rejects(addWorktree(dir, "feat/x", { origin: fresh }), /様子が変わった/);
  const taken = await worktreeOriginOf(dir, "feat/x", { base: null, fromDir: dir, recorded: null });
  git("branch", "-D", "feat/x");
  await assert.rejects(addWorktree(dir, "feat/x", { origin: taken }), /様子が変わった/);
  assert.equal(git("branch", "--list", "feat/x").toString(), "");
});

test("省いたときの元は、違う綴りで取り出していても（git switch Base）、実際のブランチの名前で返す", async () => {
  const { dir, git, sha } = repoWithBase();
  git("symbolic-ref", "HEAD", "refs/heads/Base");
  assert.deepEqual((await worktreeOriginOf(dir, "feat/x", { base: null, fromDir: dir, recorded: null })).base, { sha: sha("refs/heads/base"), ref: "refs/heads/base" });
});

test("同じ名前のタグがあっても、ブランチのほうを元にする", async () => {
  const { dir, git, sha } = repoWithBase();
  git("tag", "base", "main");
  await make(dir, "feat/x", branchBase("base"));
  assert.equal(sha("refs/heads/feat/x"), sha("refs/heads/base"));
});

test("省いたら fromDir のいまのブランチから、ブランチから外れていればそのコミットから作る", async () => {
  const { dir, git, sha } = repoWithBase();
  const from = path.join(tempDir({ real: true }), "from");
  git("worktree", "add", "-q", from, "base");
  assert.deepEqual((await worktreeOriginOf(dir, "feat/x", { base: null, fromDir: from, recorded: null })).base, { sha: sha("base"), ref: "refs/heads/base" });
  gitIn(from)("checkout", "-q", "--detach");
  assert.deepEqual((await worktreeOriginOf(dir, "feat/x", { base: null, fromDir: from, recorded: null })).base, { sha: sha("base"), ref: null });
  // 作業するフォルダがもうなければ、本体のブランチ
  assert.deepEqual((await worktreeOriginOf(dir, "feat/x", { base: null, fromDir: path.join(from, "no"), recorded: null })).base, { sha: sha("main"), ref: "refs/heads/main" });
});

test("省いたときと「もうあるブランチを取り出す」は、ブランチがあれば元を使わずに取り出す", async () => {
  const { dir, sha } = repoWithBase();
  assert.equal((await make(dir, "base", null)).how, "checked_out");
  assert.equal((await make(dir, "base", { kind: "checkout" })).how, "reused");
  assert.equal(sha("refs/heads/base"), sha("base"));
});

test("取り出すはずのブランチがなければ、新しく作らずに断る", async () => {
  const { dir, git } = repoWithBase();
  await assert.rejects(make(dir, "gone", { kind: "checkout" }), Conflict);
  assert.equal(git("branch", "--list", "gone").toString(), "");
});

test("元から新しく作るはずが、同じ名前のブランチがもうあれば断る。元から動いていなければ送り直しとみなして使う", async () => {
  const { dir, git } = repoWithBase();
  await make(dir, "feat/x", branchBase("base"));
  assert.equal((await make(dir, "feat/x", branchBase("base"))).how, "reused");
  git("branch", "other", "main");
  await assert.rejects(make(dir, "other", branchBase("base")), Conflict);
});

test("作ったあとに元が進んでいても、記録の元が同じでブランチが動いていなければ、送り直しとみなして使う", async () => {
  const { dir, git, sha } = repoWithBase();
  const recorded = { base_ref: "refs/heads/base", base_sha: sha("base") };
  await make(dir, "feat/x", branchBase("base"));
  git("checkout", "-q", "base");
  git("commit", "-q", "--allow-empty", "-m", "base 2");
  await assert.rejects(make(dir, "feat/x", branchBase("base")), Conflict);
  assert.equal((await make(dir, "feat/x", branchBase("base"), recorded)).how, "reused");
  assert.deepEqual((await worktreeOriginOf(dir, "feat/x", { base: branchBase("base"), fromDir: dir, recorded })).base, { sha: recorded.base_sha, ref: "refs/heads/base" });
  // 記録と違う元を選んだ・ブランチがもう動いていれば、送り直しではない
  await assert.rejects(make(dir, "feat/x", branchBase("main"), recorded), Conflict);
  git("branch", "-f", "moved", "main");
  await assert.rejects(make(dir, "moved", branchBase("base"), recorded), Conflict);
});

test("元が見つからなければ、ほかの元で作らずに断る", async () => {
  const { dir, git } = repoWithBase();
  await assert.rejects(make(dir, "feat/x", branchBase("gone")), (e: Error) => e instanceof Invalid && e.message.includes("「gone」"));
  assert.equal(git("branch", "--list", "feat/x").toString(), "");
});
