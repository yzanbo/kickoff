import assert from "node:assert/strict";
import { test } from "vitest";
import { authStatusPlan, autoCompactEnv, CLAUDE_ENV, claudeProjectsDir } from "./internals";
import { agentEnv } from "./env";

test("autoCompactEnv: 決めたときだけ CLAUDE_AUTOCOMPACT_PCT_OVERRIDE を渡す", () => {
  assert.deepEqual(autoCompactEnv(50), { CLAUDE_AUTOCOMPACT_PCT_OVERRIDE: "50" });
  assert.deepEqual(autoCompactEnv(null), {});
});

test("会話記録のフォルダは CLAUDE_CONFIG_DIR があればその中の projects", () => {
  assert.equal(claudeProjectsDir({ CLAUDE_CONFIG_DIR: "/c" }), "/c/projects");
});

test("agentEnv: 自動のメモリを切る環境変数（CLAUDE_CODE_DISABLE_AUTO_MEMORY=1）を付ける", () => {
  assert.equal(agentEnv()[CLAUDE_ENV.disableAutoMemory], "1");
});

test("authStatusPlan: 名前を変える前の Max 20x（max と種類 max_20x）は ultra、ほかは種別のまま", () => {
  assert.equal(authStatusPlan({ subscriptionType: "max", planTier: "max_20x" }), "ultra");
  assert.equal(authStatusPlan({ subscriptionType: "max", planTier: "max_5x" }), "max");
  assert.equal(authStatusPlan({ subscriptionType: "max" }), "max");
  assert.equal(authStatusPlan({ subscriptionType: "pro", planTier: "pro" }), "pro");
  assert.equal(authStatusPlan({}), undefined);
});
