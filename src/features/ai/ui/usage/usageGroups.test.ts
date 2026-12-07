import assert from "node:assert/strict";
import { test } from "vitest";
import type { ProviderUsage } from "@shared/ai/usage";
import { makeProviderStatus, makeProviderUsage } from "@shared/ai/testing";
import { groupPlanOf, usageGroups } from "./usageGroups";

const service = (provider: ProviderUsage["provider"], patch: Partial<ProviderUsage> = {}): ProviderUsage =>
  makeProviderUsage(provider, { plan: "plus", windows: [{ key: "primary", label: "5時間", utilization: 10, resets_at: null }], ...patch });

/** 届いている使用状況の一覧から引く（プランの枠の AI の店と一覧をまとめた形） */
const from = (list: ProviderUsage[] | undefined) => (provider: ProviderUsage["provider"]) => list?.find((u) => u.provider === provider);

const kinds = (groups: ReturnType<typeof usageGroups>) => groups.map((g) => `${g.provider}:${g.kind}`);

test("Claude はいつも出し、Codex・Gemini は枠を読めるときだけ並べる（3 つとも同じプランの枠のまとまり）", () => {
  const statuses = [makeProviderStatus("claude"), makeProviderStatus("codex"), makeProviderStatus("gemini")];
  assert.deepEqual(kinds(usageGroups({ foreground: null, statuses, usageOf: from([service("codex"), service("gemini")]) })), ["claude:plan", "codex:plan", "gemini:plan"]);
  assert.deepEqual(kinds(usageGroups({ foreground: null, statuses, usageOf: from([service("codex", { status: "unavailable" }), service("gemini")]) })), ["claude:plan", "gemini:plan"]);
  // 使用状況がまだ届いていなくても Claude は出す
  assert.deepEqual(kinds(usageGroups({ foreground: "claude", statuses: undefined, usageOf: from(undefined) })), ["claude:plan"]);
});

test("前に出しているチャットの AI は、枠を読めなくてもチップだけは出す", () => {
  assert.deepEqual(kinds(usageGroups({ foreground: "codex", statuses: undefined, usageOf: from(undefined) })), ["claude:plan", "codex:plan"]);
  assert.deepEqual(kinds(usageGroups({ foreground: "gemini", statuses: undefined, usageOf: from([service("gemini", { status: "unavailable" })]) })), ["claude:plan", "gemini:plan"]);
  assert.deepEqual(kinds(usageGroups({ foreground: "copilot", statuses: undefined, usageOf: from([service("copilot")]) })), ["claude:plan", "copilot:service"]);
  assert.deepEqual(kinds(usageGroups({ foreground: "cursor", statuses: undefined, usageOf: from([]) })), ["claude:plan", "cursor:missing"]);
});

test("API キーで動かす AI は「使った分の支払い」（枠を出さない理由があれば添える）。Codex・Gemini はキーを置いたときか前に出しているときだけ", () => {
  const apiKey = { auth_mode: "api_key" as const };
  assert.deepEqual(kinds(usageGroups({ foreground: null, statuses: [makeProviderStatus("claude", apiKey)], usageOf: from([]) })), ["claude:pay"]);
  assert.deepEqual(kinds(usageGroups({ foreground: null, statuses: [makeProviderStatus("codex", { ...apiKey, has_api_key: true })], usageOf: from([]) })), ["claude:plan", "codex:pay"]);
  assert.deepEqual(kinds(usageGroups({ foreground: null, statuses: [makeProviderStatus("codex", { ...apiKey, has_api_key: false })], usageOf: from([]) })), ["claude:plan"]);
  const guide = "Google AI Studio で確認してください。";
  const groups = usageGroups({
    foreground: "gemini",
    statuses: [makeProviderStatus("gemini", apiKey)],
    usageOf: from([service("gemini", { status: "unavailable", windows: [], message: guide })]),
  });
  assert.deepEqual(kinds(groups), ["claude:plan", "gemini:pay"]);
  assert.deepEqual(groups.at(-1), { provider: "gemini", kind: "pay", guide });
});

test("groupPlanOf: plan は使用枠、service はサービス情報からプラン名を取り、pay・missing は null を返す", () => {
  assert.equal(groupPlanOf({ provider: "claude", kind: "plan" }, service("claude", { plan: "ultra" })), "ultra");
  assert.equal(groupPlanOf({ provider: "gemini", kind: "plan" }, service("gemini", { plan: null })), null);
  assert.equal(groupPlanOf({ provider: "codex", kind: "plan" }, undefined), null);
  assert.equal(groupPlanOf({ provider: "copilot", kind: "service", service: service("copilot", { plan: "pro" }) }, undefined), "pro");
  assert.equal(groupPlanOf({ provider: "copilot", kind: "service", service: service("copilot", { plan: null }) }, undefined), null);
  assert.equal(groupPlanOf({ provider: "claude", kind: "pay" }, service("claude", { plan: "ultra" })), null);
  assert.equal(groupPlanOf({ provider: "cursor", kind: "missing", service: service("cursor", { plan: "pro" }) }, undefined), null);
});
