// API のテスト: ブランチの名前の、大文字・小文字の違い（名前の変更・違う綴りで取り出している作業場所）と、消せずに残った退避（共通の準備は testing/testServer.ts）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { failingGit } from "@/foundation/core/testing/failingGit";
import { bareRemote, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { forgetWorktrees } from "@/foundation/core/workplace/worktrees";

function spelling() {
  const { call, project } = setup({ features: ["git"] });
  const { dir, git } = gitRepo({ dir: project.repo_path, files: { "a.txt": "one\n" } });
  // 名前の大文字・小文字を区別しないディスクのとおりに動かす
  git("config", "core.ignorecase", "true");
  const base = `/api/projects/${project.id}/git`;
  return { dir, git, act: (body: Record<string, unknown>, worktree?: string) => call("POST", `${base}/branch-action${worktree ? `?worktree=${encodeURIComponent(worktree)}` : ""}`, body) };
}

/** branch を取り出したワークツリーで、綴り typed で git switch と打ったところ（区別するディスクでも同じになるよう、HEAD を直に書く） */
function typedAs(dir: string, git: ReturnType<typeof gitIn>, branch: string, typed: string): string {
  const wt = `${dir}-other`;
  git("worktree", "add", "-q", wt, branch);
  gitIn(wt)("symbolic-ref", "HEAD", `refs/heads/${typed}`);
  forgetWorktrees(dir);
  return wt;
}

test("名前の変更: 変えるブランチ自身とは、大文字・小文字の違いを比べない。ほかのブランチとは比べて断る", async () => {
  const { git, act } = spelling();
  git("branch", "Feat/x");
  assert.equal((await act({ action: "rename_branch", branch: "Feat/x", name: "feat/y" })).status, 200);
  assert.notEqual(git("branch", "--list", "feat/y").trim(), "");
  git("branch", "feat/z");
  const refused = await act({ action: "rename_branch", branch: "feat/y", name: "Feat/w" });
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /「feat\/z」と大文字・小文字だけが違います/);
});

test("ほかの作業場所が違う綴りで取り出しているブランチは、取り出し・早送り・プル・名前の変更を断る（git は断らずに進める）。自分の場所なら、正しい綴りに直せる", async () => {
  const { dir, git, act } = spelling();
  git("remote", "add", "origin", bareRemote(dir));
  git("fetch", "-q", "origin");
  git("branch", "fix", "main");
  git("push", "-q", "origin", "fix");
  git("branch", "--set-upstream-to=origin/fix", "fix");
  typedAs(dir, git, "fix", "Fix");
  const before = git("rev-parse", "fix");
  for (const body of [{ action: "checkout", branch: "fix" }, { action: "fast_forward", branch: "fix" }, { action: "pull", branch: "fix" }, { action: "rename_branch", branch: "fix", name: "other" }]) {
    const res = await act(body);
    assert.equal(res.status, 400, body.action);
    assert.match(res.body.error, /作業場所（[\s\S]*-other）/, body.action);
  }
  assert.equal(git("rev-parse", "fix"), before);
  assert.equal(git("branch", "--show-current").trim(), "main");

  git("symbolic-ref", "HEAD", "refs/heads/Main");
  forgetWorktrees(dir);
  assert.equal((await act({ action: "checkout", branch: "main" })).status, 200);
  assert.equal(git("symbolic-ref", "HEAD").trim(), "refs/heads/main");
});

test("退避を戻したあとに消せなければ、変更は戻り、退避が残っていることを伝える", async () => {
  const { dir, git, act } = spelling();
  fs.writeFileSync(path.join(dir, "a.txt"), "two\n");
  git("stash", "push", "-q");
  const hash = git("rev-parse", "stash@{0}").trim();
  failingGit("stash\\ drop*");
  const res = await act({ action: "stash_pop", hash });
  assert.equal(res.status, 409);
  assert.match(res.body.error, /変更は戻しましたが、退避を消せなかった/);
  assert.equal(fs.readFileSync(path.join(dir, "a.txt"), "utf8"), "two\n");
  assert.equal(git("rev-parse", "stash@{0}").trim(), hash);
  // 消すだけのときは、消せない理由をそのまま伝える
  assert.match((await act({ action: "stash_drop", hash })).body.error, /テストで失敗させた/);
});
