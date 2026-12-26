// 控えに入れたブランチを消す: 控えてから消すまでの間に先が進んだとき・消えたあとに控えを直せないとき（一時の Git とゴミ箱で確かめる）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { errorOf, setup } from "@/app/core/testing/testServer";
import { saveBranchRef, trashRef } from "@/features/git/core/index";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { listWorktrees } from "@/foundation/core/workplace/worktrees";
import { BranchGoneError, deleteSavedBranch, deletedTipOf } from "./branchRemove";
import { discardWorktree } from "./discard";
import { failingGit } from "@/foundation/core/testing/failingGit";

/** 移る予約の元に選ばれていない */
const moveBases = { assertFree: async () => {} };

/** main と、1 コミット進んだ feat のあるリポジトリ */
function repoWithFeat() {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  const commitOn = (parent: string, message: string) => git("commit-tree", `${parent}^{tree}`, "-p", parent, "-m", message).trim();
  const tip = commitOn("main", "feat の 1");
  git("branch", "feat", tip);
  return { dir, git, tip, commitOn };
}

test("deletedTipOf: git branch -D の出力から、消した先を省かない番号で読む", () => {
  const sha = "0d6ae98e8e752717527388d21dc78b58c6a9782c";
  assert.equal(deletedTipOf(`Deleted branch feat/x (was ${sha}).\n`), sha);
  assert.equal(deletedTipOf("Deleted branch x (was 0d6ae98).\n"), null);
  assert.equal(deletedTipOf(""), null);
});

test("deleteSavedBranch: 控えてから先が進んでいたら、控えを消えた先に直す。使っているブランチは消さず、ふつうの失敗にする", async () => {
  const { dir, git, tip, commitOn } = repoWithFeat();
  await saveBranchRef(dir, "t1", tip);
  const moved = commitOn(tip, "feat の 2");
  git("branch", "-f", "feat", moved);
  await deleteSavedBranch(dir, "feat", { trashId: "t1", tip }, moveBases);
  assert.equal(git("branch", "--list", "feat").trim(), "");
  assert.equal(git("rev-parse", trashRef("t1", "branch")).trim(), moved);

  await assert.rejects(deleteSavedBranch(dir, "main", { trashId: "t2", tip }, moveBases), (e: unknown) => !(e instanceof BranchGoneError));
  assert.notEqual(git("branch", "--list", "main").trim(), "");
});

test("discardWorktree: ブランチが消えたあとに控えを直せなければ、フォルダと控えをゴミ箱に残し、消えた先の番号を返す", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo, git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const wt = `${repo}-feat`;
  git("worktree", "add", "-q", "-b", "feat", wt);
  const { root } = (await listWorktrees(repo, { fresh: true })).find((w) => w.branch === "feat")!;
  gitIn(root)("commit", "-q", "--allow-empty", "-m", "控えに入れた先");
  const saved = gitIn(root)("rev-parse", "HEAD").trim();
  const moved = git("commit-tree", `${saved}^{tree}`, "-p", saved, "-m", "あとから進んだ先").trim();
  const { item, branchGone } = await discardWorktree(ctx.trashBin, {
    repo,
    root, outermost: root,
    projectId: ctx.project.id,
    byChatId: null,
    label: "ワークツリー feat",
    details: { branch: "feat", head: saved, has_branch_ref: true, has_changes_ref: false },
    branchTip: saved,
    deleteBranch: "feat",
    moveBases,
    // 控えたあとで先が進み、控えの参照も書けなくなった
    withRepoLock: (run) => {
      git("update-ref", "refs/heads/feat", moved);
      fs.writeFileSync(path.join(repo, ".git", `${trashRef(ctx.trashBin.items.list(ctx.project.id)[0].id, "branch")}.lock`), "");
      return run();
    },
  });
  assert.ok(branchGone instanceof BranchGoneError);
  assert.equal(branchGone.sha, moved);
  assert.match(branchGone.message, new RegExp(`git branch feat ${moved}`));
  assert.equal(git("branch", "--list", "feat").trim(), "");
  assert.equal(fs.existsSync(root), false, "フォルダは戻さない");
  assert.ok((await ctx.trashBin.storedOf(item)).item);
  assert.equal(git("rev-parse", trashRef(item.id, "branch")).trim(), saved, "控えは残す");
});

test("discardWorktree: フォルダを移したあとで、ほかがブランチを先に消していたら、フォルダを戻さずに済んだものとし、控えを残す", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo, git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  git("worktree", "add", "-q", "-b", "feat", `${repo}-feat`);
  const { root } = (await listWorktrees(repo, { fresh: true })).find((w) => w.branch === "feat")!;
  gitIn(root)("commit", "-q", "--allow-empty", "-m", "ここだけ");
  const saved = gitIn(root)("rev-parse", "HEAD").trim();
  const { item, branchGone } = await discardWorktree(ctx.trashBin, {
    repo,
    root, outermost: root,
    projectId: ctx.project.id,
    byChatId: null,
    label: "ワークツリー feat",
    details: { branch: "feat", head: saved, has_branch_ref: true, has_changes_ref: false },
    branchTip: saved,
    deleteBranch: "feat",
    moveBases,
    withRepoLock: (run) => {
      git("branch", "-D", "feat");
      return run();
    },
  });
  assert.deepEqual([branchGone, fs.existsSync(root)], [null, false]);
  assert.equal(git("rev-parse", trashRef(item.id, "branch")).trim(), saved);
});

test("discardWorktree: ブランチが残っているか読めなければ、フォルダを戻さずに控えを残し、消せなかったことを返す", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo, git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  git("worktree", "add", "-q", "-b", "feat", `${repo}-feat`);
  const { root, head } = (await listWorktrees(repo, { fresh: true })).find((w) => w.branch === "feat")!;
  // HEAD がないと、git はこのフォルダをリポジトリとして読めない
  const [headFile, aside] = [path.join(repo, ".git", "HEAD"), path.join(repo, ".git", "HEAD.aside")];
  const { item, branchGone, branchKept } = await discardWorktree(ctx.trashBin, {
    repo,
    root, outermost: root,
    projectId: ctx.project.id,
    byChatId: null,
    label: "ワークツリー feat",
    details: { branch: "feat", head, has_branch_ref: true, has_changes_ref: false },
    branchTip: head,
    deleteBranch: "feat",
    moveBases,
    withRepoLock: (run) => {
      fs.renameSync(headFile, aside);
      return run();
    },
  });
  fs.renameSync(aside, headFile);
  assert.deepEqual([branchGone, fs.existsSync(root)], [null, false]);
  assert.match(branchKept ?? "", /^ブランチ「feat」を消せませんでした（/);
  assert.equal(git("rev-parse", trashRef(item.id, "branch")).trim(), head);
});

test("discardWorktree: ブランチを消せず、フォルダも元の場所へ戻せなければ、ゴミ箱に残したまま、消せなかったことを返す", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo, git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  git("worktree", "add", "-q", "-b", "feat", `${repo}-feat`);
  const { root, head } = (await listWorktrees(repo, { fresh: true })).find((w) => w.branch === "feat")!;
  const { item, branchGone, branchKept } = await discardWorktree(ctx.trashBin, {
    repo,
    root, outermost: root,
    projectId: ctx.project.id,
    byChatId: null,
    label: "ワークツリー feat",
    details: { branch: "feat", head, has_branch_ref: true, has_changes_ref: false },
    branchTip: head,
    deleteBranch: "feat",
    moveBases,
    withRepoLock: (run) => {
      // 本体が取り出したので git が断り、元の場所には別のものができている
      git("switch", "-q", "feat");
      fs.mkdirSync(root);
      fs.writeFileSync(path.join(root, "other.txt"), "別のもの\n");
      return run();
    },
  });
  assert.equal(branchGone, null);
  assert.match(branchKept ?? "", /^ブランチ「feat」を消せませんでした（/);
  assert.deepEqual(fs.readdirSync(root), ["other.txt"]);
  assert.ok((await ctx.trashBin.storedOf(item)).item);
  assert.equal(git("rev-parse", trashRef(item.id, "branch")).trim(), head);
});

test("discardWorktree: 控えを作れず、フォルダも元の場所へ戻せなければ、ブランチが残ったこと（外れたワークツリーなら、控えのないコミット）を返す", async () => {
  for (const branch of ["feat", null]) {
    const ctx = setup({ features: ["worktrees"] });
    const { dir: repo, git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
    git("worktree", "add", "-q", ...(branch ? ["-b", branch] : ["--detach"]), `${repo}-feat`);
    const { root, head } = (await listWorktrees(repo, { fresh: true })).find((w) => !w.main)!;
    // フォルダを移したあと、控えを作る前に、元の場所に別のものができた
    const putFolder: typeof ctx.trashBin.putFolder = async (...args) => {
      const item = await ctx.trashBin.putFolder(...args);
      fs.mkdirSync(root);
      fs.writeFileSync(path.join(root, "other.txt"), "別のもの\n");
      return item;
    };
    const repair = failingGit("update-ref*");
    const plan = { repo, root, outermost: root, projectId: ctx.project.id, byChatId: null, label: "ワークツリー", details: { branch, head, has_branch_ref: true, has_changes_ref: false }, branchTip: head, deleteBranch: branch, moveBases, withRepoLock: <T>(run: () => Promise<T>) => run() };
    const { item, branchKept, unsaved } = await discardWorktree(Object.assign(Object.create(ctx.trashBin) as typeof ctx.trashBin, { putFolder }), plan);
    repair();
    assert.match(branchKept ?? "", branch ? /^ブランチ「feat」を消せませんでした（/ : /^$/);
    assert.match(unsaved ?? "", branch ? /^$/ : new RegExp(`^コミット ${head.slice(0, 7)} の控えを作れませんでした（`));
    assert.ok((await ctx.trashBin.storedOf(item)).item);
    if (branch) assert.equal(git("rev-parse", branch).trim(), head);
  }
});

test("フォルダを移してからブランチを消すまでの間に、そのブランチを元に移る予約ができたら、フォルダを元へ戻して断る", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir: repo, git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  git("worktree", "add", "-q", "-b", "feat", `${repo}-feat`);
  const { root, head } = (await listWorktrees(repo, { fresh: true })).find((w) => w.branch === "feat")!;
  const asked: string[][] = [];
  const plan = { repo, root, outermost: root, projectId: ctx.project.id, byChatId: null, label: "ワークツリー feat", details: { branch: "feat", head, has_branch_ref: true, has_changes_ref: false }, branchTip: head, deleteBranch: "feat" };
  const held = {
    assertFree: async (_repo: string, refs: readonly string[]) => {
      asked.push([...refs]);
      throw new Error("移る予約の元です");
    },
  };
  await assert.rejects(discardWorktree(ctx.trashBin, { ...plan, moveBases: held, withRepoLock: (run) => run() }), /移る予約の元です/);
  assert.deepEqual(asked, [["refs/heads/feat"]]);
  assert.ok(fs.existsSync(path.join(root, "a.txt")));
  assert.deepEqual([git("rev-parse", "feat").trim(), ctx.trashBin.items.list(ctx.project.id)], [head, []]);
});

test("違う綴り（git switch Feat）で取り出したワークツリーは、ブランチごと消す前に、直し方を出して断る。ブランチを残すなら消せる", async () => {
  const ctx = setup({ features: ["worktrees"] });
  const { dir, git } = gitRepo({ dir: ctx.project.repo_path, files: { "a.txt": "a\n" } });
  const wt = `${dir}-feat`;
  git("worktree", "add", "-q", "-b", "feat", wt);
  gitIn(wt)("symbolic-ref", "HEAD", "refs/heads/Feat");
  const { path: listed } = (await listWorktrees(dir, { fresh: true })).find((w) => !w.main)!;
  const remove = (delete_branch: boolean) => ctx.api("POST /api/projects/:projectId/git/worktrees/remove", { params: { projectId: ctx.project.id }, body: { path: listed, force: true, delete_branch } });
  const refused = await remove(true);
  assert.deepEqual([refused.status, fs.existsSync(wt)], [400, true]);
  assert.match(errorOf(refused), /「feat」を「Feat」という綴りで[\s\S]*git switch feat /);
  assert.equal((await remove(false)).status, 200);
  assert.ok(!fs.existsSync(wt));
  assert.match(git("branch", "--list", "feat"), /feat/);
});
