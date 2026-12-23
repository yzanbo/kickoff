// 退避に入れる途中で失敗したとき（macOS のロックしたファイルで起こす）
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { onTestFinished, test } from "vitest";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { HalfStashed, stashForCarry } from "./carryStash";

/** ロックした locked.txt の変更と、ほかのいろいろな変更のある作業場所（ロックしたファイルは外せないので、退避が途中で失敗する） */
function lockedRepo() {
  const { dir, git } = gitRepo({ files: { "locked.txt": "1\n", "a.txt": "a\n", "staged.txt": "s\n", "gone.txt": "g\n", "[x].txt": "x\n", "x.txt": "x\n" } });
  const write = (name: string, text: string) => fs.writeFileSync(path.join(dir, name), text);
  write("locked.txt", "2\n");
  write("a.txt", "a changed\n");
  write("[x].txt", "glob\n");
  write("staged.txt", "staged\n");
  git("add", "staged.txt");
  write("staged.txt", "after\n");
  fs.rmSync(path.join(dir, "gone.txt"));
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
