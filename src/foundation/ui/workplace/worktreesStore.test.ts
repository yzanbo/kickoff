import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import type { GitWorktree } from "@shared/foundation/workplace";
import { makeWorktree } from "@shared/foundation/testing/data";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { aliveWorktree, worktreesStore, worktreeSources, type WorktreeSource } from "./worktreesStore";

test("作業場所があるか: 手元の一覧にあれば読み直さず、なければ取り直した一覧で決める（作ったばかりのものを、もうないと取り違えない）", async () => {
  const [old, made] = [makeWorktree("/repo-worktrees/old"), makeWorktree("/repo-worktrees/made")];
  const list = vi.fn(async (): Promise<GitWorktree[]> => [old, made]);
  useTestContributions([worktreeSources.item({ list } as unknown as WorktreeSource)]);
  worktreesStore.set(1, [old]);
  onTestFinished(() => worktreesStore.drop(1));
  assert.equal(await aliveWorktree(1, null), null);
  assert.equal(await aliveWorktree(1, old.path), old.path);
  assert.equal(list.mock.calls.length, 0);
  assert.equal(await aliveWorktree(1, made.path), made.path);
  assert.equal(await aliveWorktree(1, "/repo-worktrees/removed"), null);
  list.mockRejectedValue(new Error("つながらない"));
  assert.equal(await aliveWorktree(1, "/repo-worktrees/removed"), "/repo-worktrees/removed", "取り直せなければ、本体とは決めない");
});
