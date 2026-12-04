// Gemini（agy）のモデルの一覧・考える深さ・/ のコマンドと、/ のコマンドで頼む手での圧縮を偽の agy で確かめる（本物の agy・アカウントは使わない）
import { test } from "vitest";
import assert from "node:assert/strict";
import { recorder } from "@/features/ai/core/providers/testing/contract";
import { agyAgent, agyParams, onPrompt, promptsOf, update } from "@/features/ai/core/providers/testing/acp";
import type { FakeAcpAgent } from "@/features/ai/core/testing/fakeStdioServer";
import { geminiProvider } from "./provider";

/** agy 1.5.24 の session/new の答えの設定の選択肢（確かめの記録の形） */
const AGY_CONFIG = [
  { id: "model", name: "Model", category: "model", type: "select", currentValue: "gemini-4-hydrogen", options: [{ value: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" }] },
  { id: "thought_level", name: "Thinking Level", category: "thought_level", type: "select", currentValue: "high", options: ["low", "medium", "high", "xhigh"].map((v) => ({ value: v, name: v })) },
];
const AGY_COMMANDS = [
  { name: "goal", description: "Run until the specified goal is completely finished." },
  { name: "compact", description: "Compact the conversation now (summarize history to free up the context window)." },
];

/** 会話を開くと設定の選択肢を答え、/ のコマンドを知らせる偽の agy（コマンドは答えより先に届く） */
function catalogAgent(): FakeAcpAgent {
  const agent = agyAgent();
  agent.handle("session/new", (_p, s) => {
    update(s, { sessionUpdate: "available_commands_update", availableCommands: AGY_COMMANDS });
    return { sessionId: "ses-1", configOptions: AGY_CONFIG, modes: { currentModeId: "default", availableModes: [{ id: "default", name: "Default" }, { id: "plan", name: "Plan" }] } };
  });
  return agent;
}

test("Gemini（agy）のモデルの一覧とコマンド: まだ何も届いていなければ一時フォルダの会話で 1 回だけ確かめ、あとは覚えた値を使う", async () => {
  const agent = catalogAgent();
  const provider = geminiProvider({ spawn: agent.spawn });
  const models = await provider.models!();
  assert.deepEqual(models.map((m) => [m.value, m.efforts, m.default_effort, m.is_default]), [["gemini-4-hydrogen", ["low", "medium", "high", "xhigh"], "high", true]]);
  assert.deepEqual((await provider.commands!("/w")).map((c) => c.name), ["compact", "goal"]);
  assert.equal(agent.spawned.length, 1, "確かめは 1 回だけ（コマンドも同じ会話で届いた）");
  assert.notEqual(agent.spawned[0].cwd, "/w", "作業場所ではなく一時フォルダで開く");
});

test("Gemini（agy）の実行: 開いた会話の設定の選択肢とコマンドを覚え（確かめの起動はしない）、選んだ深さの max は xhigh で送る", async () => {
  const agent = catalogAgent();
  const provider = geminiProvider({ spawn: agent.spawn });
  await provider.run(agyParams({ effort: "max", model: "gemini-4-hydrogen" }), recorder().cb, new AbortController().signal);
  const sets = agent.requests.filter((r) => r.method === "session/set_config_option").map((r) => [r.params.configId, r.params.value]);
  assert.deepEqual(sets, [["thought_level", "xhigh"]], "いまの値のモデルは送らない");
  assert.equal((await provider.models!()).length, 1);
  assert.deepEqual((await provider.commands!("/w")).map((c) => c.name), ["compact", "goal"]);
  assert.equal(agent.spawned.length, 1, "実行で届いたものを使い、確かめの会話は開かない");
});

test("Gemini（agy）の実行: 深さ・モデルを決めていなければ設定の選択肢を変えない", async () => {
  const agent = catalogAgent();
  await geminiProvider({ spawn: agent.spawn }).run(agyParams(), recorder().cb, new AbortController().signal);
  assert.equal(agent.requests.filter((r) => r.method === "session/set_config_option").length, 0);
});

test("Gemini（agy）の手での圧縮: /compact の文だけを送り（作業ごとの文脈を付けない）、空の返答で終わったら Kickoff が「圧縮しました」の記録を出す", async () => {
  const agent = agyAgent({ sessionCapabilities: { resume: {} } });
  agent.handle("session/resume", (p, s) => {
    update(s, { sessionUpdate: "available_commands_update", availableCommands: AGY_COMMANDS }, p.sessionId);
    update(s, { sessionUpdate: "usage_update", used: 400_000, size: 1_048_576 }, p.sessionId);
    return { sessionId: p.sessionId };
  });
  onPrompt(agent, (s) => {
    update(s, { sessionUpdate: "usage_update", used: 30_000, size: 1_048_576 });
  });
  const rec = recorder();
  const result = await geminiProvider({ spawn: agent.spawn }).run(agyParams({ prompt: "/compact", compact: true, resumeSessionId: "ses-1", turnContext: "いまの時刻" }), rec.cb, new AbortController().signal);
  assert.equal(result.status, "completed");
  assert.deepEqual(promptsOf(agent).map((r) => r.params.prompt), [[{ type: "text", text: "/compact" }]]);
  const compact = rec.events.find((e) => e.type === "compact");
  assert.deepEqual({ ...compact, duration_ms: typeof compact.duration_ms }, { type: "compact", trigger: "manual", pre_tokens: 400_000, post_tokens: 30_000, duration_ms: "number" });
});
