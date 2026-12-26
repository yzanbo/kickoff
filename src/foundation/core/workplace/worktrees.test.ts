// 作業場所の一覧と解決（いちばん深い作業場所・?worktree= の解き方・一覧の覚え）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { makeWorktree } from "@shared/foundation/testing/data";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { failingGit } from "@/foundation/core/testing/failingGit";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { cutOffWorktree, releaseCutOff } from "./cutOff";
import { branchMatcher } from "./reads";
import { branchesInUse, branchHolder, deepestWorkplace, findNamedWorktree, forgetWorktrees, listWorktrees, goneRecordProblem, newWorktreeProblem, otherSpellingHolder, removeWorktree, requireWorktree, resolveWorkdir, worktreeRootFor } from "./worktrees";

test("deepestWorkplace: いちばん深い作業場所。末尾の / や似た名前のフォルダで間違えない", () => {
  const wps = [{ path: "/r/app" }, { path: "/r/app/.wt/feat" }, { path: "/r/app-2" }];
  assert.equal(deepestWorkplace("/r/app/sub", wps)?.path, "/r/app");
  assert.equal(deepestWorkplace("/r/app/.wt/feat", wps)?.path, "/r/app/.wt/feat");
  assert.equal(deepestWorkplace("/r/app-2/x", wps)?.path, "/r/app-2");
  assert.equal(deepestWorkplace("/r/application", wps), undefined);
});

test("一覧は作った・消したとき・forgetWorktrees で取り直す。?worktree= を解く", async () => {
  const { dir: repo, git } = gitRepo({ dir: path.join(tempDir(), "app"), files: { "a.txt": "a\n" } });
  assert.equal((await listWorktrees(repo)).length, 1);
  // Kickoff の外で足したもの（HEAD の見張りが覚えを捨てる）
  const outside = path.join(path.dirname(repo), "outside");
  git("worktree", "add", "-q", "-b", "outside", outside);
  forgetWorktrees(repo);
  assert.equal((await listWorktrees(repo)).length, 2);
  // 作ったら forgetWorktrees で一覧に出る（作るのは worktrees の機能の create.ts）。消したら、すぐ一覧から消える
  git("worktree", "add", "-q", "-b", "feat/x", path.join(path.dirname(repo), "feat-x"));
  forgetWorktrees(repo);
  const made = (await listWorktrees(repo)).find((w) => w.branch === "feat/x")!;
  assert.ok(made);
  assert.equal((await listWorktrees(repo)).length, 3);
  assert.equal(await resolveWorkdir(repo, made.path), made.path);
  assert.equal(await resolveWorkdir(repo, undefined), repo);
  assert.equal(await requireWorktree(repo, undefined), null);
  await assert.rejects(requireWorktree(repo, "/nowhere"), /このプロジェクトのワークツリーではありません/);
  assert.equal((await removeWorktree(repo, made.path, { force: true })).length, 2);
  // 返した一覧を書き換えても、覚えたものは変わらない
  const list = await listWorktrees(repo);
  list[0].branch = "changed";
  list.pop();
  assert.deepEqual(
    (await listWorktrees(repo)).map((w) => w.branch),
    ["main", "outside"],
  );
  fs.rmSync(outside, { recursive: true, force: true });
});

test("ブランチにプロジェクトのフォルダがないワークツリーは、一覧で folder_missing の印が付き、requireWorktree は 404 で断る", async () => {
  // リポジトリの中のフォルダ app をプロジェクトにする
  const { dir: top, git } = gitRepo({ dir: path.join(tempDir(), "repo"), files: { "app/a.txt": "a\n", "b.txt": "b\n" } });
  const repo = path.join(top, "app");
  // app のないブランチをワークツリーに取り出す
  git("checkout", "-q", "--orphan", "bare");
  git("rm", "-rq", "--cached", "app");
  fs.rmSync(path.join(top, "app"), { recursive: true, force: true });
  git("commit", "-qm", "app なし");
  git("checkout", "-qf", "main");
  const wtRoot = path.join(path.dirname(top), "repo-bare");
  git("worktree", "add", "-q", wtRoot, "bare");
  const withApp = path.join(path.dirname(top), "repo-feat");
  git("worktree", "add", "-q", "-b", "feat", withApp);
  forgetWorktrees(repo);
  const list = await listWorktrees(repo);
  const bare = list.find((w) => w.branch === "bare")!;
  // git は実体のパス（/private/var/…）で答えるので、末尾で比べる
  assert.ok(bare.path.endsWith(`${path.basename(wtRoot)}/app`));
  assert.equal(bare.folder_missing, true);
  assert.equal(list.find((w) => w.branch === "feat")!.folder_missing, false);
  assert.equal(list.find((w) => w.main)!.folder_missing, false);
  await assert.rejects(requireWorktree(repo, bare.path), /プロジェクトフォルダがありません/);
});

test("本体が使っているブランチは、作業場所の答えの大文字・小文字が違っていても（git switch Main）見つかる", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  git("symbolic-ref", "HEAD", "refs/heads/Main");
  const inUse = await branchesInUse(dir);
  assert.deepEqual(inUse.map((used) => [used.branch, used.worktree.main]), [["Main", true]]);
  assert.equal((await branchHolder(dir, "main"))?.main, true);
  // 手で false にしていても、ディスクが区別しなければ同じブランチ
  git("config", "core.ignorecase", "false");
  assert.equal((await branchHolder(dir, "main"))?.main, true);
  assert.equal((await otherSpellingHolder(dir, "main"))?.main, true);
  assert.equal(await otherSpellingHolder(dir, "Main"), null, "同じ綴りなら git が見る");
});

test("大文字・小文字だけ違うブランチを別のものとして持てるリポジトリ（reftable）では、使っていないほうを、使っているものと取り違えない", async () => {
  const dir = tempDir();
  const git = gitIn(dir);
  git("init", "-q", "-b", "main", "--ref-format=reftable");
  git("commit", "-q", "--allow-empty", "-m", "init");
  git("branch", "Main");
  assert.equal(await branchHolder(dir, "Main"), null);
  assert.equal((await branchHolder(dir, "main"))?.main, true);
  const same = await branchMatcher(dir);
  assert.deepEqual([same("Main", "main"), same("main", "main")], [false, true]);
});

test("新しいワークツリーの名前: もうあるブランチと、大文字・小文字だけ違う名前（「/」の前だけでも）は、理由を出して断る", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  git("branch", "feat/a");
  assert.match((await newWorktreeProblem(dir, "main")) ?? "", /同じ名前のブランチ/);
  assert.match((await newWorktreeProblem(dir, "Main")) ?? "", /「main」と大文字・小文字だけが違います/);
  assert.match((await newWorktreeProblem(dir, "Feat/b")) ?? "", /「feat\/a」と大文字・小文字だけが違います/);
  assert.equal(await newWorktreeProblem(dir, "feat/b"), null);
});

test("新しいワークツリーの名前: 置き場所に、フォルダのなくなったワークツリーの記録があれば、理由を出して断る（動かしただけのものをつなぎ直せるように、記録には触らない）", async () => {
  const { dir, git } = gitRepo({ dir: path.join(tempDir({ real: true }), "app"), files: { "a.txt": "a\n" } });
  const root = await worktreeRootFor(dir, "feat/b");
  git("worktree", "add", "-q", "-b", "other", root);
  assert.match((await newWorktreeProblem(dir, "feat/b")) ?? "", /フォルダがもうあります/);
  assert.equal(await goneRecordProblem(dir, "feat/b"), null);
  fs.renameSync(root, `${root}-moved`);
  assert.match((await newWorktreeProblem(dir, "feat/b")) ?? "", /「other」のワークツリーの記録がありますが.*worktree repair/);
  assert.ok(git("worktree", "list").includes(root));
});

const named = [
  makeWorktree("/r/app", { main: true, branch: "main" }),
  makeWorktree("/r/app-worktrees/feat-x/web", { root: "/r/app-worktrees/feat-x", branch: "feat/x" }),
  makeWorktree("/r/app-worktrees/detached", { branch: null }),
];

test("findNamedWorktree: フォルダ・一番上・ブランチの名前・フォルダの名前で引く。前後の空白は無視し、空なら undefined", () => {
  for (const name of ["/r/app-worktrees/feat-x/web", "/r/app-worktrees/feat-x", "feat/x", " feat-x "]) assert.equal(findNamedWorktree(named, name)?.branch, "feat/x");
  assert.equal(findNamedWorktree(named, "main")?.main, true);
  // 別のブランチに切り替えたワークツリーのフォルダの名前より、ブランチの名前を先に見る。フォルダの名前が 2 つに当てはまれば決めない
  const moved = [...named, makeWorktree("/other/feat-x", { branch: "wip" }), makeWorktree("/r/app-worktrees/z", { branch: "detached" })];
  assert.equal(findNamedWorktree(moved, "detached")?.path, "/r/app-worktrees/z");
  assert.equal(findNamedWorktree(moved, "feat-x"), undefined);
  assert.equal(findNamedWorktree(named, "nope"), undefined);
  assert.equal(findNamedWorktree(named, "  "), undefined);
  assert.equal(findNamedWorktree(named, undefined), undefined);
});

test("作っている途中で切れたワークツリー（initializing のロック）は見分けて消せる。利用者がロックしたものは違う", async () => {
  const { dir: repo, git } = gitRepo({ dir: path.join(tempDir({ real: true }), "app"), files: { "a.txt": "a\n" } });
  const [half, locked] = ["half", "locked"].map((name) => path.join(path.dirname(repo), name));
  git("worktree", "add", "-q", "-b", "half", half);
  git("worktree", "add", "-q", "-b", "locked", locked);
  git("worktree", "lock", "--reason", "使う", locked);
  fs.writeFileSync(path.join(repo, ".git", "worktrees", "half", "locked"), "initializing");
  assert.deepEqual([await cutOffWorktree(repo, half), await cutOffWorktree(repo, locked), await cutOffWorktree(repo, repo)], ["adding", null, null]);
  await assert.rejects(removeWorktree(repo, locked, { force: true }), "利用者のロックは外さない");
  await assert.rejects(removeWorktree(repo, half, { force: true }));
  await removeWorktree(repo, half, { force: true, halfMade: true, deleteBranch: true });
  assert.ok(!fs.existsSync(half));
  assert.equal(git("branch", "--list", "half").trim(), "");
});

test("消している途中で切れたワークツリーは、もう一度呼ぶと続きから消せる（「.git」から消えていても）。もう消さないなら、印を外す", async () => {
  const { dir: repo, git } = gitRepo({ dir: path.join(tempDir({ real: true }), "app"), files: { "a.txt": "a\n" } });
  const [cut, kept] = ["cut", "kept"].map((name) => path.join(path.dirname(repo), name));
  for (const dir of [cut, kept]) {
    git("worktree", "add", "-q", "-b", path.basename(dir), dir);
    git("worktree", "lock", "--reason", "kickoff-removing", dir);
  }
  fs.rmSync(path.join(cut, ".git"));
  assert.equal(await cutOffWorktree(repo, cut), "removing");
  await removeWorktree(repo, cut, { force: true, deleteBranch: true });
  assert.deepEqual([fs.existsSync(cut), git("branch", "--list", "cut")], [false, ""]);
  await releaseCutOff(repo, kept, { adding: false });
  forgetWorktrees(repo);
  assert.equal((await listWorktrees(repo)).find((w) => w.path === kept)?.locked, false);
});

test("消している途中で止まったら、消しかけの印が残り、もう一度呼ぶと続きから消せる", async () => {
  const { dir: repo, git } = gitRepo({ dir: path.join(tempDir({ real: true }), "app"), files: { "a.txt": "a\n" } });
  const dir = path.join(path.dirname(repo), "cut");
  git("worktree", "add", "-q", "-b", "cut", dir);
  const pass = failingGit("*worktree\\ remove*");
  await assert.rejects(removeWorktree(repo, dir, { force: true, deleteBranch: true }));
  assert.equal(await cutOffWorktree(repo, dir), "removing");
  pass();
  await removeWorktree(repo, dir, { force: true, deleteBranch: true });
  assert.deepEqual([fs.existsSync(dir), git("branch", "--list", "cut")], [false, ""]);
});
