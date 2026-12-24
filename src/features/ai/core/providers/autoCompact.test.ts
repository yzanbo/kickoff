// 自動圧縮の上限を、それぞれの AI の渡し方で渡すか（偽の SDK・CLI で確かめる。本物の AI・アカウントは使わない）
import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { fakeClaudeSdk } from "@/features/ai/core/testing/fakeClaudeSdk";
import { fakeCopilotClient } from "@/features/ai/core/testing/fakeCopilotClient";
import { agyAgent, agyParams } from "./testing/acp";
import { recorder, turnParams } from "./testing/contract";
import { claudeTurnEnv } from "./claude/env";
import { ClaudeProvider } from "./claude/provider";
import { threadOverrides } from "./codex/config";
import { CopilotProvider } from "./copilot/provider";
import { cursorProvider } from "./cursor/provider";
import { geminiProvider } from "./gemini/provider";
import type { ProviderTurnParams } from "./types";

const signal = () => new AbortController().signal;
const AGY_VAR = "AGY_CLI_AUTO_COMPACT_OVERRIDE";

test("Claude Code: 設定の autoCompactWindow に選んだ量をそのまま渡す。既定なら渡さない", async () => {
  const settingsWith = async (patch: Partial<ProviderTurnParams>) => {
    const fake = fakeClaudeSdk();
    await new ClaudeProvider({ sdk: fake.sdk, executable: "claude" }).run(turnParams(patch), recorder().cb, signal());
    return fake.queries[0]!.options.settings;
  };
  assert.deepEqual(await settingsWith({ autoCompactTokens: 2_000_000, knownContextWindow: 200_000 }), { ultracode: false, autoCompactWindow: 2_000_000 });
  assert.deepEqual(await settingsWith({ autoCompactTokens: 200_000, fastMode: true }), { ultracode: false, fastMode: true, autoCompactWindow: 200_000 });
  assert.deepEqual(await settingsWith({}), { ultracode: false });
});

test("Claude Code: 上限を決めた作業だけ、手元と実行環境に残った自動圧縮の変数を外す", () => {
  vi.stubEnv("CLAUDE_AUTOCOMPACT_PCT_OVERRIDE", "40");
  const env = { CLAUDE_CODE_AUTO_COMPACT_WINDOW: "100000", GH_TOKEN: "g" };
  const kept = claudeTurnEnv({ env, autoCompactTokens: null });
  assert.deepEqual([kept.CLAUDE_AUTOCOMPACT_PCT_OVERRIDE, kept.CLAUDE_CODE_AUTO_COMPACT_WINDOW], ["40", "100000"]);
  const dropped = claudeTurnEnv({ env, autoCompactTokens: 200_000, auth: { mode: "api_key", apiKey: "k" } });
  assert.ok(!("CLAUDE_AUTOCOMPACT_PCT_OVERRIDE" in dropped) && !("CLAUDE_CODE_AUTO_COMPACT_WINDOW" in dropped));
  assert.deepEqual([dropped.GH_TOKEN, dropped.ANTHROPIC_API_KEY], ["g", "k"]);
});

test("Codex: スレッドの上書き model_auto_compact_token_limit に選んだ量をそのまま渡す。既定なら渡さない", () => {
  const limitOf = (patch: Partial<ProviderTurnParams>) => threadOverrides(turnParams(patch), "kickoff-test").config?.model_auto_compact_token_limit;
  assert.equal(limitOf({ autoCompactTokens: 500_000, knownContextWindow: 258_400 }), 500_000);
  assert.equal(limitOf({}), undefined);
});

test("Gemini（agy）: 起動の環境変数で、分かっている上限に収めて渡す。既定と Cursor には足さない", async () => {
  const envWith = async (patch: Partial<ProviderTurnParams>, make = geminiProvider) => {
    const agent = agyAgent();
    await make({ spawn: agent.spawn }).run(agyParams(patch), recorder().cb, signal());
    return agent.spawned[0]!.env[AGY_VAR];
  };
  assert.equal(await envWith({ autoCompactTokens: 200_000, knownContextWindow: 1_000_000 }), "200000");
  assert.equal(await envWith({ autoCompactTokens: 800_000, knownContextWindow: 256_000 }), "256000");
  assert.equal(await envWith({ autoCompactTokens: 800_000 }), "800000", "上限がまだ分からない");
  assert.equal(await envWith({}), undefined);
  assert.equal(await envWith({ autoCompactTokens: 200_000 }, cursorProvider), undefined);
});

test("Copilot: モデルの一覧の上限に対する割合で渡す（作る・続けるの両方。止めて待つ割合の手前まで）。モデルか上限が分からなければ渡さない", async () => {
  const fake = fakeCopilotClient();
  const row = (id: string, limit: number) => ({ id, name: id, capabilities: { supports: { vision: false, reasoningEffort: false }, limits: { max_context_window_tokens: limit } } });
  fake.models = [row("big", 1_000_000), row("zero", 0)];
  fake.onSend = (s) => {
    s.emit("user.message", { content: "x" });
    s.idle();
  };
  const provider = new CopilotProvider({ clientFactory: fake.factory });
  const sessionWith = async (patch: Partial<ProviderTurnParams>) => {
    await provider.run(turnParams(patch), recorder().cb, signal());
    return fake.sessions.at(-1)!.config.infiniteSessions;
  };
  assert.deepEqual(await sessionWith({ model: "big", autoCompactTokens: 200_000 }), { enabled: true, backgroundCompactionThreshold: 0.2 });
  assert.deepEqual(await sessionWith({ model: "big", autoCompactTokens: 1_000_000, resumeSessionId: "s-1" }), { enabled: true, backgroundCompactionThreshold: 0.94 });
  assert.equal(await sessionWith({ model: "big" }), undefined);
  assert.equal(await sessionWith({ model: null, autoCompactTokens: 200_000 }), undefined);
  assert.equal(await sessionWith({ model: "zero", autoCompactTokens: 200_000 }), undefined);
  assert.equal(await sessionWith({ model: "gone", autoCompactTokens: 200_000, knownContextWindow: 1_000_000 }), undefined);
  assert.deepEqual((await provider.models!()).map((m) => m.context_window), [1_000_000, undefined]);
});
