import assert from "node:assert/strict";
import { test } from "vitest";
import { defaultBranchOf, type BranchTips } from "./refs";

const branches = (over: Partial<BranchTips>): BranchTips => ({ tips: new Map(), heads: new Map(), remotes: [], linked: null, ...over });

test("既定のブランチ: 見るリモート（origin・upstream・連携先）の HEAD を先に見る。ほかの人の fork の HEAD は、main も master もないときだけ使う", () => {
  const heads = new Map([["alice", "wip"], ["company", "develop"]]);
  const remotes = ["origin", "alice", "company"];
  assert.equal(defaultBranchOf(branches({ heads, remotes, linked: "company" })), "develop");
  assert.equal(defaultBranchOf(branches({ heads: new Map([...heads, ["origin", "trunk"]]), remotes, linked: "company" })), "trunk");
  assert.equal(defaultBranchOf(branches({ heads, remotes, tips: new Map([["refs/heads/main", "1"]]) })), "main");
  assert.equal(defaultBranchOf(branches({ heads, remotes })), "wip");
  assert.equal(defaultBranchOf(branches({})), null);
});
