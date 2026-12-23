// ワークツリーのフォルダの見分けと、フォルダのない記録を 1 件だけ外すこと（一時の Git で確かめる）
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { dropWorktreeRecord, folderStateOf, missingVolumeOf, shownFolderState } from "./folderState";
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

/** 大文字・小文字を区別しないディスクか（区別するディスクでは、綴りの違うパスは別のもの） */
const ignoresCase = fs.existsSync(os.tmpdir().toUpperCase());

test.skipIf(!ignoresCase)("folderStateOf: 親フォルダの大文字・小文字だけを変えても「ある」。記録も外さない", async () => {
  const base = tempDir({ real: true });
  const { dir, git } = gitRepo({ dir: path.join(base, "Site", "app"), files: { "a.txt": "a\n" } });
  git("worktree", "add", "-q", "-b", "a", path.join(base, "Site", "a"));
  fs.renameSync(path.join(base, "Site"), path.join(base, "site"));
  const repo = path.join(base, "site", "app");
  const root = (await listWorktrees(repo, { fresh: true })).find((w) => w.branch === "a")!.root;
  assert.equal(await folderStateOf(repo, root), "present");
  assert.equal(await folderStateOf(dir, path.join(base, "site", "a")), "present");
  await assert.rejects(dropWorktreeRecord(repo, root), /フォルダがあります/);
});

test("dropWorktreeRecord: 別のワークツリーへのリンクに替わった記録があっても、頼んだ場所の記録だけを外す", async () => {
  const { dir, rootOf, branchesLeft } = await withWorktrees("a", "b");
  const [a, b] = [rootOf("a"), rootOf("b")];
  // a の場所が b へのリンクになった（実体で比べると、a と b の記録がどちらも b に見える）
  fs.rmSync(a, { recursive: true });
  fs.symlinkSync(b, a);
  assert.equal(await folderStateOf(dir, b), "present");
  assert.equal(await folderStateOf(dir, a), "replaced");
  await dropWorktreeRecord(dir, a);
  assert.deepEqual(await branchesLeft(), ["b"]);
});

test("folderStateOf: 読めないだけなら「ない」「別のもの」とせずに投げる（画面に出す様子は「ある」）", async () => {
  const { dir, rootOf, branchesLeft } = await withWorktrees("a");
  const root = rootOf("a");
  for (const locked of [path.join(root, ".git"), root]) {
    const { mode } = fs.statSync(locked);
    fs.chmodSync(locked, 0o000);
    onTestFinished(() => fs.chmodSync(locked, mode));
    await assert.rejects(folderStateOf(dir, root), /調べられませんでした/, locked);
    await assert.rejects(dropWorktreeRecord(dir, root), /調べられませんでした/, locked);
    assert.equal(await shownFolderState(dir, root), "present");
    fs.chmodSync(locked, mode);
  }
  assert.deepEqual(await branchesLeft(), ["a"]);
});

test("folderStateOf: 本体を動かしてつながりが切れたワークツリーは「別のもの」とせず、直し方を伝える", async () => {
  const { dir, rootOf } = await withWorktrees("a");
  const root = rootOf("a");
  const moved = path.join(tempDir({ real: true }), "app");
  fs.renameSync(dir, moved);
  await assert.rejects(folderStateOf(moved, root), /git worktree repair/);
  gitIn(moved)("worktree", "repair", root);
  assert.equal(await folderStateOf(moved, root), "present");
});

test("folderStateOf・missingVolumeOf: 外れたディスクへのリンクだけが残っていれば「ない」で、ディスクは行き先で見る", async () => {
  const { dir, rootOf } = await withWorktrees("a");
  const root = rootOf("a");
  fs.rmSync(root, { recursive: true });
  fs.symlinkSync("/Volumes/kickoff-test-no-disk/a", root);
  assert.equal(await folderStateOf(dir, root), "missing");
  assert.equal(await missingVolumeOf(root), "kickoff-test-no-disk");
  assert.equal(await missingVolumeOf(path.join(root, "app")), "kickoff-test-no-disk");
  // 輪になったリンクでも止まる
  const loop = path.join(tempDir(), "loop");
  fs.symlinkSync(loop, loop);
  assert.equal(await missingVolumeOf(loop), null);
});

test("missingVolumeOf: 空のフォルダだけが残っていて、ディスクがつながっていなければ名前を返す", async () => {
  const volumes = tempDir({ real: true });
  fs.mkdirSync(path.join(volumes, "SSD"));
  assert.equal(await missingVolumeOf(path.join(volumes, "SSD", "app"), volumes), "SSD");
  assert.equal(await missingVolumeOf(path.join(volumes, "SSD"), volumes), "SSD");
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
