// 退避に入れる途中で失敗したとき（macOS のロックしたファイルで起こす）
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test, vi } from "vitest";
import { commitFile, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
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
