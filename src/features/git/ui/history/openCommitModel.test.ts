import assert from "node:assert/strict";
import { test } from "vitest";
import type { GitCommit } from "@shared/git/types";
import { openCommitStep } from "./openCommitModel";

const commit = (hash: string): GitCommit => ({ hash, parents: [], author: "a", email: "a@example.com", date: "2026-12-04T00:00:00Z", refs: [], subject: hash });

test("openCommitStep: 読み込み中は待ち、表にあればその行、なければ詳細だけ読む", () => {
  const commits = [commit("bbb"), commit("aaa")];
  assert.deepEqual(openCommitStep(undefined, "aaa"), { kind: "wait" });
  assert.deepEqual(openCommitStep(commits, "aaa"), { kind: "row", commit: commits[1] });
  assert.deepEqual(openCommitStep(commits, "ccc"), { kind: "fetch" });
  // 読み込みに失敗した（空の一覧）ときも詳細だけ
  assert.deepEqual(openCommitStep([], "aaa"), { kind: "fetch" });
});
