import assert from "node:assert/strict";
import { test } from "vitest";
import type { ProviderUsage } from "@shared/ai/usage";
import type { ProviderId } from "@shared/settings/types";
import { callDef, testTurn } from "@/foundation/core/testing/toolCalls";
import { usageText, usageToolGroup } from "./tools";

const claude: ProviderUsage = {
  provider: "claude",
  status: "ok",
  plan: "Max",
  account: null,
  windows: [
    { key: "five_hour", label: "5 時間", utilization: 42.4, resets_at: "2026-11-13T15:00:00Z" },
    { key: "seven_day", label: "週", utilization: null, resets_at: null },
    { key: "model:Fable", label: "週（Fable）", utilization: 10, resets_at: null },
  ],
  notes: [],
  pay_as_you_go: null,
  fetched_at: "2026-11-13T12:00:00Z",
};

const gemini: ProviderUsage = {
  ...claude,
  provider: "gemini",
  plan: null,
  windows: [{ key: "gemini-weekly", label: "週", utilization: 34.3, resets_at: "2026-12-11T13:51:35Z" }],
  fetched_at: "2026-12-05T00:00:00Z",
};

test("get_usage: 使った割合と残り・リセットの時刻（取れなければその理由）", () => {
  assert.equal(
    usageText(claude),
    [
      "Claude のプランの使用枠（2026-11-13T12:00:00Z に取得・プラン Max）:",
      "- 5 時間: 42% 使用（残り 58%）・2026-11-13T15:00:00Z にリセット",
      "- 週: まだ始まっていません",
      "- 週（Fable）: 10% 使用（残り 90%）",
      "- 追加の使用枠: 不明（Claude から追加の使用枠の情報が返っていません）",
    ].join("\n"),
  );
  assert.match(usageText({ ...claude, status: "error", windows: [], message: "API キー" }), /取得できません（API キー）/);
  assert.match(usageText({ ...claude, status: "unavailable", windows: [] }), /取得できません（API キーで使っているなど）/);
  assert.match(usageText({ ...claude, error: "timeout" }), /前に取った値です: timeout/);
});

test("get_usage: 週の枠だけのプラン（Gemini）はその枠だけ、Codex はクレジットの様子と補足を添え、見られない理由は AI の文のまま", () => {
  assert.equal(usageText(gemini), ["Gemini（Antigravity） のプランの使用枠（2026-12-05T00:00:00Z に取得）:", "- 週: 34% 使用（残り 66%）・2026-12-11T13:51:35Z にリセット"].join("\n"));
  const codex: ProviderUsage = { ...claude, provider: "codex", plan: "plus", windows: [{ key: "primary", label: "5時間", utilization: 20, resets_at: null }], notes: ["クレジット残り 150"] };
  assert.equal(
    usageText(codex),
    ["Codex のプランの使用枠（2026-11-13T12:00:00Z に取得・プラン plus）:", "- 5時間: 20% 使用（残り 80%）", "- クレジット: 不明（Codex からクレジットの情報が返っていません）", "- クレジット残り 150"].join("\n"),
  );
  assert.equal(usageText({ ...gemini, status: "unavailable", windows: [], message: "Gemini にログインしていません" }), "Gemini（Antigravity） のプランの使用枠は取得できません（Gemini にログインしていません）。");
});

test("get_usage のツール: 既定はこのチャットの AI の枠、scope: all なら Claude・Codex・Gemini の枠を並べる", async () => {
  const usages: Partial<Record<ProviderId, ProviderUsage>> = { claude, gemini, codex: { ...gemini, provider: "codex", status: "unavailable", windows: [], message: "Codex にログインしていません" } };
  const asked: ProviderId[] = [];
  const group = usageToolGroup({ current: async (id) => (asked.push(id), usages[id]!) });
  const call = (provider: string, args: Record<string, unknown> = {}) => {
    const turn = testTurn({ provider });
    return callDef(group.open(turn)![0]!, args, turn);
  };
  assert.equal(await call("gemini"), usageText(gemini));
  assert.deepEqual(asked, ["gemini"]);
  assert.equal(await call("claude"), usageText(claude));
  const all = await call("claude", { scope: "all" });
  assert.equal(all, [usageText(claude), "Codex のプランの使用枠は取得できません（Codex にログインしていません）。", usageText(gemini)].join("\n\n"));
  // 枠を読めない AI のチャットでは、その旨と scope: all の案内を返す（取りに行かない）
  asked.length = 0;
  assert.match(await call("cursor"), /Cursor のプランの使用枠は Kickoff では読めません（scope: all で、Claude・Codex・Gemini（Antigravity） の枠を返します）/);
  assert.deepEqual(asked, []);
});
