import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { dropCarryBackups, keepCarryBackup, keepMoveBase } from "./carryBackup";
import { dropStash } from "./stashes";
import { stashForCarry } from "./carryStash";

test("控えは退避を消しても残り、決めた時刻より前に作ったものだけ消す（利用者の退避は触らない）", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a\n" } });
  const carry = async (text: string) => {
    fs.writeFileSync(path.join(dir, "a.txt"), text);
    const carried = await stashForCarry(dir, "Kickoff の控え: 試し");
    assert.ok(carried);
    return carried;
  };
  const old = await carry("old\n");
  await keepCarryBackup(dir, old.sha, 1000);
  await dropStash(dir, old.sha);
  const fresh = await carry("fresh\n");
  await keepCarryBackup(dir, fresh.sha, 2000);
  const kept = () => git("for-each-ref", "--format=%(objectname)", "refs/kickoff/carry/").split("\n").filter(Boolean).sort();
  assert.deepEqual(kept(), [old.sha, fresh.sha].sort());
  assert.equal(git("show", `${old.sha}:a.txt`), "old\n");
  await keepMoveBase(dir, git("rev-parse", "main").trim(), 1000);
  await dropCarryBackups(dir, 2000, new Set([git("rev-parse", "main").trim()]));
  assert.notEqual(git("for-each-ref", "refs/kickoff/move-base/"), "", "待っている予約の元は、古くても残す");
  await dropCarryBackups(dir, 2000);
  assert.deepEqual(kept(), [fresh.sha]);
  assert.equal(git("for-each-ref", "refs/kickoff/move-base/"), "", "移る予約の元も、同じ時に消す");
  assert.match(git("stash", "list"), /Kickoff の控え: 試し kickoff-carry-/);
});
