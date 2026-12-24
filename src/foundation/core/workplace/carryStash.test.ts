// 退避に入れる途中で失敗したとき（macOS のロックしたファイルで起こす）
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test, vi } from "vitest";
import { commitFile, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { applyCarry } from "./carry";
import { HalfStashed, stashForCarry } from "./carryStash";

/** ロックした locked.txt の変更と、ほかのいろいろな変更のある作業場所（ロックしたファイルは外せないので、退避が途中で失敗する） */
function lockedRepo(more: Record<string, string> = {}) {
  const { dir, git } = gitRepo({ files: { "locked.txt": "1\n", "a.txt": "a\n", "staged.txt": "s\n", "gone.txt": "g\n", "[x].txt": "x\n", "x.txt": "x\n", "z.txt": "z\n", "zgone.txt": "g\n", ...more } });
  const write = (name: string, text: string) => fs.writeFileSync(path.join(dir, name), text);
  write("locked.txt", "2\n");
  write("a.txt", "a changed\n");
  write("[x].txt", "glob\n");
  write("staged.txt", "staged\n");
  git("add", "staged.txt");
  write("staged.txt", "after\n");
  fs.rmSync(path.join(dir, "gone.txt"));
  // 名前の順に外していくので、ロックしたファイルより前と後ろの両方に置く
  write("z.txt", "z changed\n");
  fs.rmSync(path.join(dir, "zgone.txt"));
  write("added.txt", "added\n");
  git("add", "added.txt");
  write("新しい ファイル.txt", "new\n");
  const locked = path.join(dir, "locked.txt");
  execFileSync("chflags", ["uchg", locked]);
  onTestFinished(() => void execFileSync("chflags", ["nouchg", locked]));
  return { dir, git, read: (name: string) => fs.readFileSync(path.join(dir, name), "utf8") };
}

test("ロックしたファイルがあって退避に入れきれなければ、変更を元のとおり（ステージの状態も）に戻し、退避を消して投げる", async () => {
  const { dir, git, read } = lockedRepo();
  const before = git("status", "--porcelain", "-z");
  await assert.rejects(stashForCarry(dir), (e: Error) => !(e instanceof HalfStashed) && /locked\.txt/.test(e.message));
  assert.equal(git("status", "--porcelain", "-z"), before);
  assert.deepEqual([read("a.txt"), read("[x].txt"), read("staged.txt"), git("show", ":staged.txt"), read("added.txt"), read("新しい ファイル.txt")], ["a changed\n", "glob\n", "after\n", "staged\n", "added\n", "new\n"]);
  assert.equal(git("stash", "list"), "");
});

/** git stash push が終わったところ（作業ツリーへ戻し始める前）で、dir の中で sh の文を流す git */
function afterStashPush(dir: string, script: string) {
  const real = execFileSync("/bin/sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const bin = tempDir();
  const lines = ["#!/bin/sh", `'${real}' "$@"`, "code=$?", `case "$*" in *stash*push*) cd '${dir}' && { ${script}; } ;; esac`, "exit $code"];
  fs.writeFileSync(path.join(bin, "git"), `${lines.join("\n")}\n`, { mode: 0o755 });
  vi.stubEnv("PATH", `${bin}${path.delimiter}${process.env.PATH ?? ""}`);
}

test("元に戻す間にほかのチャットが書いたファイル（変更したもの・新しいもの・名前の形が似た関係のないもの）は、退避の中身で上書きしない", async () => {
  const { dir, git, read } = lockedRepo();
  afterStashPush(dir, `echo ほか > a.txt; echo ほか > '新しい ファイル.txt'; echo ほか > x.txt`);
  const failure = await stashForCarry(dir).then(
    () => null,
    (e: unknown) => e,
  );
  assert.ok(failure instanceof HalfStashed);
  assert.deepEqual([read("a.txt"), read("新しい ファイル.txt"), read("x.txt")], ["ほか\n", "ほか\n", "ほか\n"]);
  // 書き換えられなかったものは戻す
  assert.deepEqual([read("[x].txt"), read("z.txt"), read("staged.txt")], ["glob\n", "z changed\n", "after\n"]);
  assert.deepEqual(failure.files, ["a.txt", "新しい ファイル.txt"]);
  assert.equal(git("show", `${failure.carried.sha}:a.txt`), "a changed\n");
});

test("元に戻しきれなければ、退避を残し、どの退避かと戻らなかったファイルを付けて投げる", async () => {
  const { dir, git } = lockedRepo();
  // 退避から戻すときに走る変換を失敗させる（中身を書けない）
  fs.writeFileSync(path.join(dir, ".git/info/attributes"), "a.txt filter=broken\n");
  git("config", "filter.broken.clean", "cat");
  git("config", "filter.broken.smudge", "sh -c 'grep -q changed && exit 1; echo a'");
  git("config", "filter.broken.required", "true");
  const failure = await stashForCarry(dir).then(
    () => null,
    (e: unknown) => e,
  );
  assert.ok(failure instanceof HalfStashed);
  assert.deepEqual(failure.files, ["a.txt"]);
  assert.match(git("stash", "list"), new RegExp(failure.carried.tag));
  assert.equal(git("show", `${failure.carried.sha}:a.txt`), "a changed\n");
});

test("元に戻すとき、一部だけ取り出す設定（sparse checkout）の範囲外と、skip-worktree・assume-unchanged の印を外さない", async () => {
  const { dir, git } = lockedRepo({ "out/far.txt": "far\n", "skip.txt": "skip\n", "assume.txt": "assume\n" });
  git("sparse-checkout", "set", "--no-cone", "/*", "!/out/");
  git("update-index", "--skip-worktree", "skip.txt");
  git("update-index", "--assume-unchanged", "assume.txt");
  const state = () => [git("status", "--porcelain", "-z"), git("ls-files", "-v")];
  const before = state();
  await assert.rejects(stashForCarry(dir), (e: Error) => !(e instanceof HalfStashed));
  assert.deepEqual(state(), before);
});

test("退避に入れる間にほかのチャットがコミットしていたら、ステージに触らず、退避を残して投げる（そのコミットを打ち消す変更を作らない）", async () => {
  const { dir, git } = lockedRepo({ "other.txt": "other\n" });
  git("branch", "ahead");
  const ahead = path.join(tempDir(), "ahead");
  git("worktree", "add", "-q", ahead, "ahead");
  commitFile(ahead, "other.txt", "ほかのチャットのコミット\n", "ほか");
  // 退避ができた直後に、ブランチを進める
  const hook = path.join(dir, ".git/hooks/reference-transaction");
  fs.writeFileSync(hook, '#!/bin/sh\n[ "$1" = committed ] && grep -q refs/stash && git update-ref refs/heads/main refs/heads/ahead\nexit 0\n', { mode: 0o755 });
  const failure = await stashForCarry(dir).then(
    () => null,
    (e: unknown) => e,
  );
  fs.rmSync(hook);
  assert.ok(failure instanceof HalfStashed);
  assert.equal(git("rev-parse", "main"), git("rev-parse", "ahead"));
  assert.ok(failure.files.includes("a.txt"));
  assert.match(git("stash", "list"), new RegExp(failure.carried.tag));
  assert.equal(git("show", ":other.txt"), "other\n");
  assert.equal(git("show", ":staged.txt"), "after\n", "ステージは、外している途中のまま");
});

/** 退避ができた直後（作業ツリーから外す前）に、main を ahead のコミットへ進める */
function commitDuringStash(dir: string, git: ReturnType<typeof gitRepo>["git"], file: string) {
  git("branch", "ahead");
  const ahead = path.join(tempDir(), "ahead");
  git("worktree", "add", "-q", ahead, "ahead");
  commitFile(ahead, file, "ほかのチャットのコミット\n", "ほか");
  const hook = path.join(dir, ".git/hooks/reference-transaction");
  fs.writeFileSync(hook, '#!/bin/sh\n[ "$1" = committed ] && grep -q refs/stash && git update-ref refs/heads/main refs/heads/ahead\nexit 0\n', { mode: 0o755 });
  return () => fs.rmSync(hook);
}

const failureOf = (dir: string) => stashForCarry(dir).then(() => null, (e: unknown) => e);

test("退避に入れる間にほかのチャットがコミットし、作業ツリーはそろっていても、ステージだけにあった中身が消えたら、退避を残して投げる", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n", "other.txt": "other\n" } });
  const write = (text: string) => fs.writeFileSync(path.join(dir, "a.txt"), text);
  write("staged\n");
  git("add", "a.txt");
  write("after\n");
  // 足してから消した新しいファイルも、中身はステージだけにある
  fs.writeFileSync(path.join(dir, "add.txt"), "add\n");
  git("add", "add.txt");
  fs.rmSync(path.join(dir, "add.txt"));
  const done = commitDuringStash(dir, git, "other.txt");
  // 退避を作ったあとの、変更を外すところだけを失敗させ、そのあとで作業ツリーの中身だけを元に戻す
  afterStashPush(dir, `git reset -q; echo after > a.txt; code=1`);
  const failure = await failureOf(dir);
  done();
  assert.ok(failure instanceof HalfStashed);
  assert.deepEqual(failure.files, ["a.txt", "add.txt"]);
  assert.equal(git("show", `${failure.carried.sha}^2:a.txt`), "staged\n");
});

test("コミットの中身のままでも「変更あり」と出るファイル（改行の決まりをあとから変えた）があれば、そのファイルの変更も含めて元のとおりに戻し、名前を挙げて断る", async () => {
  const { dir, git } = gitRepo({ files: { "crlf.txt": "1\r\n2\r\n", "edited.txt": "1\r\n2\r\n", "k.txt": "k\n" } });
  commitFile(dir, ".gitattributes", "crlf.txt text eol=lf\nedited.txt text eol=lf\n", "決まり");
  // git add -A は中身の決まりも当てるので、前のコミットの中身に戻す
  git("reset", "-q", "--soft", "HEAD~1");
  git("reset", "-q", "crlf.txt", "edited.txt");
  git("commit", "-q", "-m", "決まりだけ");
  const at = (name: string) => path.join(dir, name);
  fs.writeFileSync(at("crlf.txt"), "1\r\n2\r\n");
  fs.writeFileSync(at("edited.txt"), "1\r\nmine\r\n");
  fs.writeFileSync(at("k.txt"), "mine\n");
  git("add", "k.txt");
  const before = git("status", "--porcelain");
  assert.match(before, /^ M crlf\.txt$/m);
  const failure = await failureOf(dir);
  assert.ok(failure instanceof Error && !(failure instanceof HalfStashed));
  assert.match(failure.message, /「変更あり」と出るファイル[^:]*: crlf\.txt、edited\.txt。/);
  assert.deepEqual([git("status", "--porcelain"), git("stash", "list")], [before, ""]);
  assert.deepEqual([fs.readFileSync(at("edited.txt"), "utf8").replaceAll("\r", ""), fs.readFileSync(at("k.txt"), "utf8")], ["1\nmine\n", "mine\n"]);
});

test("元の場所にも残っていると挙げるのは、同じ中身のものだけ（リンクを同じ名前のフォルダに置き換えて、リンクの先に同じ名前があっても挙げない）", async () => {
  const outside = tempDir();
  fs.writeFileSync(path.join(outside, "in.txt"), "ほか\n");
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  fs.symlinkSync(outside, path.join(dir, "link"));
  git("add", "-A");
  git("commit", "-q", "-m", "link");
  git("rm", "-q", "link");
  fs.mkdirSync(path.join(dir, "link"));
  fs.writeFileSync(path.join(dir, "link/in.txt"), "mine\n");
  const carried = await stashForCarry(dir);
  assert.deepEqual(carried?.left, []);
});

test("リポジトリの中のフォルダに新しいファイルしかなく、退避がフォルダごと消しても、フォルダを残して続ける。消したあとで失敗したら元に戻す", async () => {
  const { dir, git } = gitRepo({ files: { "other.txt": "o\n" } });
  const app = path.join(dir, "app");
  fs.mkdirSync(app);
  fs.writeFileSync(path.join(app, "new.txt"), "new\n");
  const carried = await stashForCarry(app);
  assert.deepEqual([carried?.left, fs.readdirSync(app)], [[], []]);
  git("stash", "pop", "-q");

  afterStashPush(dir, "code=1");
  await assert.rejects(stashForCarry(app), (e: Error) => !(e instanceof HalfStashed));
  assert.equal(fs.readFileSync(path.join(app, "new.txt"), "utf8"), "new\n");
  assert.equal(git("stash", "list"), "");
  assert.match(git("for-each-ref", "refs/kickoff/carry"), /refs\/kickoff\/carry\//, "消した退避も、しばらくは戻せる");
});

test("行末の空白を直す・断る設定（apply.whitespace）でも、ステージした分も含めて、空白を変えずに入れて戻せる", async () => {
  for (const setting of ["fix", "error"]) {
    const { dir, git } = gitRepo({ files: { "a.txt": "1\n2\n3\n" } });
    git("config", "apply.whitespace", setting);
    const file = path.join(dir, "a.txt");
    fs.writeFileSync(file, "1  \n2\n3\n");
    git("add", "a.txt");
    fs.writeFileSync(file, "1  \n2\n3\t \n");
    const carried = await stashForCarry(dir);
    assert.ok(carried, setting);
    assert.equal(git("status", "--porcelain"), "", setting);
    await applyCarry(dir, carried);
    assert.deepEqual([fs.readFileSync(file, "utf8"), git("show", ":a.txt")], ["1  \n2\n3\t \n", "1  \n2\n3\n"], setting);
  }
});
