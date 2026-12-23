import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { workStateOf } from "./workState";

test("作業場所の様子の印: 変更の中身・無視しているファイルの中身・コミット・ブランチのどれかが変われば変わり、読んだだけなら変わらない", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n", ".gitignore": "*.env\n" } });
  const write = (name: string, text: string) => fs.writeFileSync(path.join(dir, name), text);
  write("a.txt", "mine\n");
  write("local.env", "1\n");
  let before = await workStateOf(dir);
  assert.ok(before);
  assert.equal(await workStateOf(dir), before);
  const changes: [string, () => unknown][] = [
    ["もう変更のあるファイルを、さらに書き換えた", () => write("a.txt", "more\n")],
    ["もとからある無視しているファイルを書き換えた", () => write("local.env", "2\n")],
    ["中身のないコミットをした", () => git("commit", "-q", "--allow-empty", "-m", "empty")],
    ["同じコミットのほかのブランチに切り替えた", () => git("switch", "-q", "-c", "other")],
  ];
  for (const [name, change] of changes) {
    change();
    const now = await workStateOf(dir);
    assert.ok(now);
    assert.notEqual(now, before, name);
    before = now;
  }
});

test("読めない作業場所は、変わっていないとは答えない", async () => {
  assert.equal(await workStateOf(path.join(tempDir(), "ない")), null);
});
