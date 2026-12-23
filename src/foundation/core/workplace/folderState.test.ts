// ワークツリーのフォルダの見分けと、フォルダのない記録を 1 件だけ外すこと（一時の Git で確かめる）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { dropWorktreeRecord, folderStateOf, missingVolumeOf } from "./folderState";
import { listWorktrees } from "./worktrees";

/** main に 1 コミットのリポジトリと、ブランチごとのワークツリー（一覧の root で返す） */
async function withWorktrees(...branches: string[]) {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n", "app/b.txt": "b\n" } });
  const base = tempDir();
  for (const b of branches) git("worktree", "add", "-q", "-b", b, path.join(base, b));
  const list = await listWorktrees(dir, { fresh: true });
  const rootOf = (branch: string) => list.find((w) => w.branch === branch)!.root;
  const branchesLeft = async () => (await listWorktrees(dir, { fresh: true })).filter((w) => !w.main).map((w) => w.branch);
  return { dir, git, rootOf, branchesLeft };
}

test("folderStateOf: ある・ない・別のものに替わった、を分ける（ロックの付いたものも・リポジトリの中のフォルダから見ても）", async () => {
  const { dir, git, rootOf } = await withWorktrees("a", "b");
  const a = rootOf("a");
  assert.equal(await folderStateOf(dir, a), "present");
  assert.equal(await folderStateOf(path.join(dir, "app"), a), "present");
  git("worktree", "lock", a);
  fs.rmSync(a, { recursive: true });
  assert.equal(await folderStateOf(dir, a), "missing");

  // .git のないフォルダ・clone や git init したフォルダ・別のリポジトリのワークツリー
  fs.mkdirSync(a);
  assert.equal(await folderStateOf(dir, a), "replaced");
  gitRepo({ dir: a });
  assert.equal(await folderStateOf(dir, a), "replaced");
  fs.rmSync(a, { recursive: true });
  gitRepo({ files: { "x.txt": "x\n" } }).git("worktree", "add", "-q", "-b", "other", a);
  assert.equal(await folderStateOf(dir, a), "replaced");
  assert.equal(await folderStateOf(dir, rootOf("b")), "present");
  await assert.rejects(folderStateOf(tempDir(), a));
});

test("folderStateOf: git の管理フォルダとの間が相対パスのワークツリーも、同じに見分ける", async () => {
  const { dir, git, rootOf } = await withWorktrees("rel");
  const root = rootOf("rel");
  const admin = path.join(fs.realpathSync(dir), ".git", "worktrees", "rel");
  fs.writeFileSync(path.join(root, ".git"), `gitdir: ${path.relative(root, admin)}\n`);
  fs.writeFileSync(path.join(admin, "gitdir"), `${path.relative(admin, path.join(root, ".git"))}\n`);
  assert.equal(await folderStateOf(dir, root), "present");
  fs.rmSync(root, { recursive: true });
  assert.equal(await folderStateOf(dir, root), "missing");
  await dropWorktreeRecord(dir, root);
  assert.ok(!git("worktree", "list").includes(path.basename(root)));
});

test("missingVolumeOf: /Volumes の下で、そのディスクが見えないときだけ名前を返す", async () => {
  assert.equal(await missingVolumeOf("/Volumes/kickoff-test-no-disk/app-worktrees/a"), "kickoff-test-no-disk");
  assert.equal(await missingVolumeOf(path.join(tempDir(), "ない")), null);
  assert.equal(await missingVolumeOf("/Volumes"), null);
});

test("dropWorktreeRecord: フォルダのない記録が 2 つあっても 1 つだけ外し、同じ場所にあるフォルダには触らない。フォルダがあれば断る", async () => {
  const { dir, rootOf, branchesLeft } = await withWorktrees("a", "b", "c");
  for (const b of ["a", "b"]) fs.rmSync(rootOf(b), { recursive: true });
  await dropWorktreeRecord(dir, rootOf("a"));
  assert.deepEqual(await branchesLeft(), ["b", "c"]);

  gitRepo({ dir: rootOf("b"), files: { "mine.txt": "別の作業\n" } });
  await dropWorktreeRecord(dir, rootOf("b"));
  assert.deepEqual(await branchesLeft(), ["c"]);
  assert.equal(gitIn(rootOf("b"))("status", "--porcelain"), "");

  await assert.rejects(dropWorktreeRecord(dir, rootOf("c")), /フォルダがあります/);
  await assert.rejects(dropWorktreeRecord(dir, rootOf("a")), /管理フォルダが見つかりません/);
  assert.deepEqual(await branchesLeft(), ["c"]);
});
