import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorktreeBaseChoices } from "@shared/foundation/worktreeBase";
import { baseChoiceOf, takenBranchesOf } from "./baseChoiceModel";
import { taskBranchName } from "./taskStartModel";

const choices: WorktreeBaseChoices = { refs: ["refs/heads/main", "refs/heads/task/0136", "refs/remotes/origin/main"], initial: { kind: "branch", ref: "refs/heads/main" }, in_use: ["refs/heads/main"], planned: [] };
const choiceOf = (patch: Partial<Parameters<typeof baseChoiceOf>[0]> = {}) => baseChoiceOf({ name: " task/0137 ", choices, picked: null, onExisting: "checkout", ...patch });

test("元の欄: 選ばなければはじめの元、選べばその元から作る。選んだ元が一覧からなくなったら、はじめの元に戻して見せる", () => {
  assert.deepEqual(choiceOf().newWorktree, { branch: "task/0137", base: { kind: "branch", ref: "refs/heads/main" } });
  const picked = choiceOf({ picked: "refs/heads/task/0136" });
  assert.equal(picked.value, "refs/heads/task/0136");
  assert.deepEqual(picked.newWorktree, { branch: "task/0137", base: { kind: "branch", ref: "refs/heads/task/0136" } });
  assert.equal(choiceOf({ picked: "refs/heads/gone" }).value, "refs/heads/main");
});

test("元の欄: もうあるブランチの名前なら、新しいチャットでは取り出し、いまあるチャットを移すときは始められない", () => {
  const checkout = choiceOf({ name: "task/0136" });
  assert.equal(checkout.state.disabled, true);
  assert.deepEqual(checkout.newWorktree, { branch: "task/0136", base: { kind: "checkout" } });
  const refused = choiceOf({ name: "task/0136", onExisting: "refuse" });
  assert.equal(refused.newWorktree, null);
  assert.match(refused.state.note ?? "", /使えません/);
  assert.equal(choiceOf({ name: "main" }).newWorktree, null, "本体が使っている");
  assert.equal(choiceOf({ name: "Task/0136" }).newWorktree, null, "大文字・小文字だけ違う");
});

test("元の欄: 一覧を読むまで・名前が空の間は始められない。まだコミットがなければ、欄を出さずに元を決めないで始める", () => {
  assert.equal(choiceOf({ choices: undefined }).newWorktree, null);
  assert.equal(choiceOf({ name: "  " }).newWorktree, null);
  const empty = choiceOf({ choices: { refs: [], initial: null, in_use: [], planned: [] } });
  assert.deepEqual([empty.options, empty.newWorktree], [[], { branch: "task/0137", base: null }]);
});

test("はじめの名前は、ワークツリーのない手元のブランチとも重ならない（リモートだけにある名前とは比べない）", () => {
  assert.equal(taskBranchName(136, takenBranchesOf(["main", null], choices)), "task/0136-2");
  assert.equal(taskBranchName(136, takenBranchesOf(["main", null], undefined)), "task/0136");
  assert.equal(taskBranchName(9, takenBranchesOf([], { refs: ["refs/remotes/origin/task/0009"], initial: null, in_use: [], planned: [] })), "task/0009");
});
