import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { commitFile, gitRepo } from "@/foundation/core/testing/gitRepo";
import { applyCarry, carryMissing, carryRefusal } from "./carry";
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

test("マージ・チェリーピックの途中なら、ぶつかりを解決済みにしたあとでも断る（途中の印だけが残って、次のコミットが中身のないマージになるため）", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  git("switch", "-q", "-c", "side");
  commitFile(dir, "a.txt", "side\n", "side");
  git("switch", "-q", "main");
  commitFile(dir, "a.txt", "main\n", "main");
  for (const [operation, label] of [["merge", "マージ"], ["cherry-pick", "チェリーピック"]]) {
    assert.throws(() => git(operation, "side"));
    fs.writeFileSync(path.join(dir, "a.txt"), "both\n");
    git("add", "a.txt");
    assert.match((await carryRefusal(dir)) ?? "", new RegExp(`^${label}の途中なので`));
    git(operation, "--abort");
    fs.writeFileSync(path.join(dir, "a.txt"), "changed\n");
    assert.equal(await carryRefusal(dir), null, "終えれば持っていける");
    git("restore", "a.txt");
  }
});
