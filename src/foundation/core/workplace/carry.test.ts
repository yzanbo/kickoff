import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { addSubmodule, commitFile, gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { applyCarry, carryChanges, carryMissing, carryRefusal } from "./carry";
import { dropStash, dropStashAt } from "./stashes";
import { stashForCarry } from "./carryStash";

/** a.txt の書き換え・b.txt の削除・まだ git add していない new.txt を退避に入れたリポジトリ */
async function carriedRepo() {
  const { dir } = gitRepo({ files: { "a.txt": "a\n", "b.txt": "b\n", "keep.txt": "keep\n" } });
  const write = (name: string, text: string) => fs.writeFileSync(path.join(dir, name), text);
  write("a.txt", "a changed\n");
  fs.rmSync(path.join(dir, "b.txt"));
  write("new.txt", "new\n");
  const carried = await stashForCarry(dir);
  assert.ok(carried);
  return { dir, write, carried };
}

test("持っていく変更のうち、その中身で入っていないファイルを挙げる（消したはずのファイル・まだ Git にないファイルも。関係のないファイルは挙げない）", async () => {
  const { dir, write, carried } = await carriedRepo();
  write("keep.txt", "ほかの変更\n");
  assert.deepEqual(await carryMissing(dir, carried), { tracked: ["a.txt", "b.txt"], untracked: ["new.txt"] });
  write("new.txt", "new\n");
  assert.deepEqual((await carryMissing(dir, carried)).untracked, [], "同じ中身なら入っている");
  fs.rmSync(path.join(dir, "new.txt"));
  write("keep.txt", "keep\n");
  await applyCarry(dir, carried);
  assert.deepEqual(await carryMissing(dir, carried), { tracked: [], untracked: [] });
});

test("リポジトリの中のフォルダでも、パスは一番上から数える（diff.relative を設定していても）", async () => {
  const { dir, git } = gitRepo({ files: { "app/a.txt": "a\n", "other.txt": "o\n" } });
  git("config", "diff.relative", "true");
  fs.writeFileSync(path.join(dir, "app/a.txt"), "a changed\n");
  fs.writeFileSync(path.join(dir, "app/new.txt"), "new\n");
  const carried = await stashForCarry(path.join(dir, "app"));
  assert.ok(carried);
  assert.deepEqual(await carryMissing(path.join(dir, "app"), carried), { tracked: ["app/a.txt"], untracked: ["app/new.txt"] });
});

test("プロジェクトのフォルダの外にステージした変更があると、名前を挙げて断る（外のステージしていない変更・中だけの変更・持っていくものがないときは断らない）", async () => {
  const { dir, git } = gitRepo({ files: { "app/a.txt": "a\n", "other.txt": "o\n" } });
  const app = path.join(dir, "app");
  fs.writeFileSync(path.join(dir, "other.txt"), "o changed\n");
  git("add", "other.txt");
  assert.equal(await carryRefusal(app), null, "持っていくものがない");
  fs.writeFileSync(path.join(app, "a.txt"), "a changed\n");
  git("add", "app/a.txt");
  assert.match((await carryRefusal(app)) ?? "", /プロジェクトのフォルダ（app）の外に、ステージした変更がある[^:]*: other\.txt。/);
  git("reset", "-q", "other.txt");
  assert.equal(await carryRefusal(app), null);
  git("add", "other.txt");
  assert.equal(await carryRefusal(dir), null, "一番上がプロジェクトなら外はない");
});

test("変更の一覧は、名前の変更を新しい名前で 1 件に数え、サブモジュールを分ける", async () => {
  const { dir, git } = gitRepo({ files: { "a b.txt": "a\n", "app/x.txt": "x\n" } });
  const sub = addSubmodule(dir, "sub");
  git("mv", "a b.txt", "c d.txt");
  fs.writeFileSync(path.join(dir, "app/新しい ファイル.txt"), "new\n");
  fs.writeFileSync(path.join(sub.dir, "in.txt"), "changed\n");
  assert.deepEqual(await carryChanges(dir), { files: ["c d.txt", "app/新しい ファイル.txt"], submodules: ["sub"] });
  assert.deepEqual(await carryChanges(path.join(dir, "app")), { files: ["app/新しい ファイル.txt"], submodules: [] }, "フォルダの中だけ。パスは一番上から");
});

test("サブモジュールの中の変更は、退避に入れず元の場所に残す。それだけなら持っていくものはなく、ほかの変更と一緒でも元へ戻せる", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  const sub = addSubmodule(dir, "sub");
  commitFile(sub.dir, "in.txt", "進めたコミット\n", "sub");
  fs.writeFileSync(path.join(sub.dir, "in.txt"), "changed\n");
  assert.equal(await stashForCarry(dir), null);
  assert.equal(await carryRefusal(dir), null);

  fs.writeFileSync(path.join(dir, "a.txt"), "a changed\n");
  git("add", "sub");
  const carried = await stashForCarry(dir);
  assert.ok(carried);
  assert.equal(fs.readFileSync(path.join(sub.dir, "in.txt"), "utf8"), "changed\n");
  assert.deepEqual(await carryMissing(dir, carried), { tracked: ["a.txt"], untracked: [] });
  await applyCarry(dir, carried);
  assert.deepEqual(await carryMissing(dir, carried), { tracked: [], untracked: [] });
});

test("マージ・チェリーピック・リバート・リベースの途中なら、ぶつかりを解決済みにしたあとでも断る（途中の印だけが残って、次のコミットが中身のないマージになるため）", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  git("switch", "-q", "-c", "side");
  commitFile(dir, "a.txt", "side\n", "side");
  git("switch", "-q", "main");
  commitFile(dir, "a.txt", "main\n", "main");
  commitFile(dir, "a.txt", "main 2\n", "main 2");
  for (const [operation, target, label] of [["merge", "side", "マージ"], ["cherry-pick", "side", "チェリーピック"], ["revert", "HEAD~1", "リバート"], ["rebase", "side", "リベース"]]) {
    assert.throws(() => git(operation, target));
    fs.writeFileSync(path.join(dir, "a.txt"), "both\n");
    git("add", "a.txt");
    assert.match((await carryRefusal(dir)) ?? "", new RegExp(`^${label}の途中なので`));
    git(operation, "--abort");
    fs.writeFileSync(path.join(dir, "a.txt"), "changed\n");
    assert.equal(await carryRefusal(dir), null, "終えれば持っていける");
    git("restore", "a.txt");
  }
});

test("退避を消すまでの間に位置がずれ、ほかの退避を消してしまったら、名前と中身を元のまま一覧へ戻す", async () => {
  const { dir, write, carried } = await carriedRepo();
  const git = gitIn(dir);
  write("keep.txt", "ほかのチャットの変更\n");
  git("stash", "push", "-q", "-m", "ほかのチャットの退避");
  const other = git("rev-parse", "stash@{0}").trim();
  // 一覧を読んだときの位置（stash@{0}）には、もうほかの退避がある
  assert.equal(await dropStashAt(dir, "stash@{0}", carried.sha), false);
  assert.equal(git("rev-parse", "stash@{0}").trim(), other);
  assert.match(git("stash", "list"), /^stash@\{0\}: On main: ほかのチャットの退避\n/);
  await dropStash(dir, carried.sha);
  assert.equal(git("stash", "list", "--format=%H").trim(), other, "自分の退避だけが消える");
});

test("中にある別の Git リポジトリは、コミットがなくても退避に入れず元の場所に残し、名前を挙げる。それだけなら持っていくものはない", async () => {
  const { dir, git } = gitRepo({ files: { "app/a.txt": "a\n" } });
  const app = path.join(dir, "app");
  const inner = gitRepo({ dir: path.join(app, "in[1]"), files: { "i.txt": "i\n" } });
  gitRepo({ dir: path.join(app, "empty") });
  fs.writeFileSync(path.join(app, "empty/i.txt"), "i\n");
  assert.deepEqual(await carryChanges(app), { files: [], submodules: ["app/empty", "app/in[1]"] });
  assert.equal(await stashForCarry(app), null);

  fs.writeFileSync(path.join(app, "a.txt"), "a changed\n");
  fs.writeFileSync(path.join(app, "new.txt"), "new\n");
  const carried = await stashForCarry(app);
  assert.ok(carried);
  assert.equal(git("status", "--porcelain"), "?? app/empty/\n?? app/in[1]/\n");
  assert.equal(git("ls-tree", "-r", "--name-only", `${carried.sha}^3`), "app/new.txt\n");
  assert.equal(fs.readFileSync(path.join(inner.dir, "i.txt"), "utf8"), "i\n");
  await applyCarry(app, carried);
  assert.deepEqual(await carryMissing(app, carried), { tracked: [], untracked: [] });
});

test("Git の退避が受け付けない変更（git add -N・大文字と小文字だけの改名）は、名前を挙げて持っていく前に断る", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n", "b.txt": "b\n" } });
  // 名前の大文字・小文字を区別しないディスクのとおりに動かす
  git("config", "core.ignorecase", "true");
  fs.writeFileSync(path.join(dir, "new.txt"), "new\n");
  git("add", "-N", "new.txt");
  assert.match((await carryRefusal(dir)) ?? "", /git add -N[^:]*: new\.txt。/);
  git("add", "new.txt");
  assert.equal(await carryRefusal(dir), null);
  git("mv", "a.txt", "A.txt");
  assert.match((await carryRefusal(dir)) ?? "", /大文字・小文字だけ[^:]*: a\.txt → A\.txt。/);
  git("mv", "A.txt", "other.txt");
  assert.equal(await carryRefusal(dir), null, "ほかの名前への変更は持っていける");
});

test("Git の管理から外してファイルを残した変更は、持っていく前に断る（同じ名前のフォルダに置き換えたものは持っていける）", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n", "b.txt": "b\n" } });
  git("rm", "-q", "--cached", "a.txt");
  fs.writeFileSync(path.join(dir, "b.txt"), "b changed\n");
  assert.match((await carryRefusal(dir)) ?? "", /管理から外した[^:]*: a\.txt。/);
  // 無視していると、状態の一覧には出ない
  fs.writeFileSync(path.join(dir, ".gitignore"), "a.txt\n");
  assert.match((await carryRefusal(dir)) ?? "", /管理から外した[^:]*: a\.txt。/);

  const swapped = gitRepo({ files: { "a.txt": "a\n" } });
  swapped.git("rm", "-q", "a.txt");
  fs.mkdirSync(path.join(swapped.dir, "a.txt"));
  fs.writeFileSync(path.join(swapped.dir, "a.txt/in.txt"), "in\n");
  assert.equal(await carryRefusal(swapped.dir), null);
  const carried = await stashForCarry(swapped.dir);
  assert.ok(carried);
  await applyCarry(swapped.dir, carried);
  assert.equal(fs.readFileSync(path.join(swapped.dir, "a.txt/in.txt"), "utf8"), "in\n");
});

test("フォルダを消して別の Git リポジトリに置き換えていたら、持っていく前に断る", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n", "in/i.txt": "i\n" } });
  git("rm", "-q", "-r", "in");
  gitRepo({ dir: path.join(dir, "in"), files: { "other.txt": "other\n" } });
  fs.writeFileSync(path.join(dir, "a.txt"), "a changed\n");
  assert.match((await carryRefusal(dir)) ?? "", /別の Git リポジトリに置き換わった[^:]*: in。/);
});

test("変更がステージの中だけにあれば（ファイルの中身はコミットと同じ・足してから消した）、持っていく前に断る。ほかの変更があれば持っていける", async () => {
  const { dir, git } = gitRepo({ files: { "app/a.txt": "a\n", "b.txt": "b\n" } });
  const app = path.join(dir, "app");
  const file = path.join(app, "a.txt");
  fs.writeFileSync(file, "staged\n");
  git("add", "-A");
  fs.writeFileSync(file, "a\n");
  // 範囲の外の変更は退避に入らないので、数えない
  fs.writeFileSync(path.join(dir, "b.txt"), "b changed\n");
  assert.match((await carryRefusal(app)) ?? "", /ステージの中だけ[^:]*: app\/a\.txt。/);
  gitRepo({ dir: path.join(app, "in"), files: { "i.txt": "i\n" } });
  assert.match((await carryRefusal(app)) ?? "", /ステージの中だけ/, "中の別のリポジトリは持っていかない");
  fs.writeFileSync(path.join(app, "new.txt"), "new\n");
  assert.equal(await carryRefusal(app), null);
  const carried = await stashForCarry(app);
  assert.ok(carried);
  await applyCarry(app, carried);
  assert.equal(git("show", ":app/a.txt"), "staged\n");
});
