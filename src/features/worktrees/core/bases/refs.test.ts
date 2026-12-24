import assert from "node:assert/strict";
import { test } from "vitest";
import { defaultBranchOf, mergeTargetTips, tipsNamed, type BranchTips } from "./refs";

const branches = (over: Partial<BranchTips>): BranchTips => ({ tips: new Map(), heads: new Map(), remotes: [], linked: null, ...over });

test("既定のブランチ: 見るリモート（origin・upstream・連携先）の HEAD を先に見る。ほかの人の fork の HEAD は、main も master もないときだけ使う", () => {
  const heads = new Map([["alice", "wip"], ["company", "develop"]]);
  const remotes = ["origin", "alice", "company"];
  assert.equal(defaultBranchOf(branches({ heads, remotes, linked: { name: "company", sure: true } })), "develop");
  assert.equal(defaultBranchOf(branches({ heads: new Map([...heads, ["origin", "trunk"]]), remotes, linked: { name: "company", sure: true } })), "trunk");
  assert.equal(defaultBranchOf(branches({ heads, remotes, tips: new Map([["refs/heads/main", "1"]]) })), "main");
  assert.equal(defaultBranchOf(branches({ heads, remotes })), "wip");
  assert.equal(defaultBranchOf(branches({})), null);
});

test("確かでない連携先は、既定のブランチには使わず、PR のマージ先を探すときだけ見る", () => {
  const tips = new Map([["refs/heads/main", "1"], ["refs/remotes/upstream/main", "1"], ["refs/remotes/company/main", "2"]]);
  const all = branches({ tips, heads: new Map([["company", "develop"]]), remotes: ["upstream", "company"], linked: { name: "company", sure: false } });
  assert.equal(defaultBranchOf(all), "main");
  assert.deepEqual(tipsNamed(all, "main"), ["1"]);
  assert.deepEqual(mergeTargetTips(all, "main"), ["1", "2"]);
  assert.deepEqual(mergeTargetTips({ ...all, linked: null }, "main"), ["1"]);
});
