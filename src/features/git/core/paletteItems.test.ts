// AI の画面を開くツールが「履歴」のブランチを引く（チャットの作業場所の Git で確かめる）
import assert from "node:assert/strict";
import { test } from "vitest";
import { gitRepo } from "@/foundation/core/testing/gitRepo";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { branchAiItems, branchNameIn } from "./paletteItems";

test("branchNameIn: refs/heads/ を外し、「-」始まり・空白のある名前を断る", () => {
  assert.equal(branchNameIn(" feature/x "), "feature/x");
  assert.equal(branchNameIn("refs/heads/main"), "main");
  for (const bad of ["", "-D", "a b", "x\ny"]) assert.throws(() => branchNameIn(bad), /ブランチの名前「.*」が正しくありません/s);
});

test("branchAiItems: チャットの作業場所のローカルのブランチだけを引く。Git でない作業場所・ないブランチは断る", async () => {
  const { dir, git } = gitRepo({ files: { "a.txt": "a" } });
  git("branch", "feature/x");
  const branches = branchAiItems();
  const place = { project: null, projectId: 1, worktree: null, workdir: dir, common: false };
  assert.deepEqual(await branches.resolve(place, "feature/x"), { item: { kind: "branch", name: "feature/x" }, label: "ブランチ「feature/x」" });
  await assert.rejects(branches.resolve(place, "origin/main"), /ブランチ「origin\/main」がありません（履歴で選べるのはローカルのブランチだけ/);
  const plain = tempDir();
  await assert.rejects(branches.resolve({ ...place, workdir: plain }, "main"), /Git で管理していないので、ブランチはありません/);
});
