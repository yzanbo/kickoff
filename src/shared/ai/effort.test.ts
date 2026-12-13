import { test } from "vitest";
import assert from "node:assert/strict";
import { effortWithin, isEffortLevel } from "./effort";

test("推論の深さの名前: Kickoff の知っている 7 つだけ（Codex の ultra・persistent も）", () => {
  for (const v of ["low", "medium", "high", "xhigh", "max", "ultra", "persistent"]) assert.equal(isEffortLevel(v), true, v);
  for (const v of ["minimal", "none", "", null, 3]) assert.equal(isEffortLevel(v), false, String(v));
});

test("モデルが持たない深さは、持つ中で選んだものより浅いうちのいちばん深いものに寄せる（なければいちばん浅いもの・一覧が空ならそのまま）", () => {
  const codexAstra = ["low", "medium", "high", "xhigh", "max", "ultra", "persistent"];
  const codexLuna = ["low", "medium", "high", "xhigh", "max"];
  const agyClaude = ["low", "medium", "high"];
  assert.equal(effortWithin("persistent", codexAstra), "persistent");
  assert.equal(effortWithin("persistent", codexLuna), "max");
  assert.equal(effortWithin("ultra", codexLuna), "max");
  assert.equal(effortWithin("max", agyClaude), "high");
  assert.equal(effortWithin("xhigh", ["low", "medium", "high", "max"]), "high", "Extra high のない Claude のモデル");
  assert.equal(effortWithin("low", ["medium", "high"]), "medium");
  assert.equal(effortWithin("max", []), "max");
  assert.equal(effortWithin("high", ["minimal", "deep"]), "high", "知らない値だけなら寄せない");
});
