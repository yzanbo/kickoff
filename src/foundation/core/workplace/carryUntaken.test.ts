import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { gitIn, gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { applyCarryTo } from "./carryApply";
import { stashForCarry } from "./carryStash";
import { untakenFiles } from "./carryUntaken";

const LINES = "1\n2\n3\n4\n5\n";

test("成功しても入らなかった変更だけを挙げる（もう同じ変更が入っているもの・合わさったもの・名前が変わったもの・ぶつかったものは挙げない）", async () => {
  const root = tempDir({ real: true });
  const files = { "ours.txt": LINES, "ours.dat": "\0a", "in.txt": LINES, "both.txt": LINES, "old.txt": `${LINES}old\n`, "clash.txt": LINES };
  const { dir, git } = gitRepo({ dir: path.join(root, "app"), files: { ".gitattributes": "ours.* merge=ours\nin.txt merge=ours\n", ...files } });
  git("config", "merge.ours.driver", "true");
  const wt = path.join(root, "wt");
  git("worktree", "add", "-q", "-b", "theirs", wt);
  const put = (at: string, name: string, text: string) => fs.writeFileSync(path.join(at, name), text);
  put(wt, "ours.txt", LINES.replace("1", "theirs"));
  put(wt, "ours.dat", "\0theirs");
  put(wt, "in.txt", LINES.replace("1", "theirs").replace("5", "mine"));
  put(wt, "both.txt", LINES.replace("1", "theirs"));
  put(wt, "clash.txt", LINES.replace("3", "theirs"));
  gitIn(wt)("mv", "old.txt", "moved.txt");
  gitIn(wt)("commit", "-q", "-am", "theirs");
  for (const name of ["ours.txt", "in.txt", "both.txt"]) put(dir, name, LINES.replace("5", "mine"));
  put(dir, "ours.dat", "\0mine");
  put(dir, "old.txt", `mine\n${LINES}old\n`);
  const clean = await stashForCarry(dir);
  assert.ok(clean);
  assert.deepEqual(await applyCarryTo(wt, clean), { kind: "clean" });
  assert.deepEqual(await untakenFiles(wt, clean), ["ours.dat", "ours.txt"]);

  gitIn(wt)("reset", "-q", "--hard");
  put(dir, "clash.txt", LINES.replace("3", "mine"));
  put(dir, "ours.txt", LINES.replace("5", "mine"));
  const clashed = await stashForCarry(dir);
  assert.ok(clashed);
  assert.equal((await applyCarryTo(wt, clashed)).kind, "conflict");
  assert.deepEqual(await untakenFiles(wt, clashed), ["ours.txt"]);
});
