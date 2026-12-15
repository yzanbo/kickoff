// Gemini（agy）のモデルの一覧・考える深さ・/ のコマンドと、/ のコマンドで頼む手での圧縮を偽の agy で確かめる（本物の agy・アカウントは使わない）
import { test } from "vitest";
import assert from "node:assert/strict";
import { recorder } from "@/features/ai/core/providers/testing/contract";
import { AGY_THOUGHT_LEVEL, agyAgent, agyParams, onPrompt, promptsOf, update } from "@/features/ai/core/providers/testing/acp";
import type { FakeAcpAgent } from "@/features/ai/core/testing/fakeStdioServer";
import { geminiProvider } from "./provider";

/** agy 1.5.24 の session/new の答えの設定の選択肢（確かめの記録の形） */
const AGY_CONFIG = [
  { id: "model", name: "Model", category: "model", type: "select", currentValue: "gemini-4-hydrogen", options: [{ value: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" }] },
  AGY_THOUGHT_LEVEL,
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

test("Gemini（agy）の /usage: 対応する CLI にはコマンドだけを送り、古い CLI ではモデルに送る前に止める", async () => {
  for (const version of ["1.5.31", "1.5.30"]) {
    const agent = agyAgent();
    agent.handle("initialize", () => ({ protocolVersion: 1, agentInfo: { name: "agy", version } }));
    const provider = geminiProvider({ spawn: agent.spawn });
    assert.equal(provider.isLocalCommand?.(" /usage "), true);
    assert.equal(provider.isLocalCommand?.("/usage の使い方"), false);
    const result = await provider.run(agyParams({ auth: { mode: "subscription", apiKey: null }, prompt: " /usage ", turnContext: "親チャットの説明" }), recorder().cb, new AbortController().signal);
    const supported = version === "1.5.31";
    assert.equal(result.status, supported ? "completed" : "failed");
    assert.deepEqual(promptsOf(agent).map((r) => r.params.prompt), supported ? [[{ type: "text", text: "/usage" }]] : []);
  }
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

/** 複数モデルを持つ agy 1.5.25 相当の偽エージェント（モデルごとに選べる深さが違う） */
function multiModelAgent(viaUpdate = false): FakeAcpAgent {
  const modelChoices = [
    { value: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" },
    { value: "gemini-4-neon", name: "Gemini 4 Neon" },
    { value: "gemini-4-carbon", name: "Gemini 4 Carbon" },
    { value: "claude-opus-5-5", name: "Claude Opus 5.5" },
    { value: "gemini-pro-orchestrator-neon", name: "Orchestrator (Neon)" },
  ];
  const levelsOf = (id: string): { levels: string[]; current: string } | null => {
    if (id === "gemini-4-hydrogen" || id === "gemini-4-neon") return { levels: ["low", "medium", "high", "xhigh"], current: "high" };
    if (id === "gemini-4-carbon" || id === "claude-opus-5-5") return { levels: ["low", "medium", "high"], current: "medium" };
    return null;
  };
  const configFor = (id: string) => {
    const model = { id: "model", name: "Model", category: "model", type: "select", currentValue: id, options: modelChoices };
    const t = levelsOf(id);
    return t ? [model, { id: "thought_level", name: "Thinking Level", category: "thought_level", type: "select", currentValue: t.current, options: t.levels.map((v) => ({ value: v, name: v })) }] : [model];
  };
  const agent = agyAgent();
  agent.handle("session/new", (_p, s) => {
    update(s, { sessionUpdate: "available_commands_update", availableCommands: AGY_COMMANDS });
    return { sessionId: "ses-1", configOptions: configFor("gemini-4-hydrogen"), modes: { currentModeId: "default", availableModes: [{ id: "default", name: "Default" }, { id: "plan", name: "Plan" }] } };
  });
  agent.handle("session/set_config_option", (p, s) => {
    const { configId, value } = p as { configId: string; value: string };
    if (configId !== "model") return { configOptions: [] };
    const next = configFor(value);
    if (viaUpdate) {
      update(s, { sessionUpdate: "config_option_update", configOptions: next });
      return { configOptions: [] };
    }
    return { configOptions: next };
  });
  return agent;
}

test("Gemini（agy）の複数モデル一覧: 確かめの会話でモデルごとの深さを集め、Carbon・Claude 5.5 から xhigh を外し Orchestrator は深さなしにする", async () => {
  for (const viaUpdate of [false, true]) {
    const agent = multiModelAgent(viaUpdate);
    const provider = geminiProvider({ spawn: agent.spawn });
    const models = await provider.models!();
    assert.deepEqual(
      models.map((m) => [m.value, m.efforts, m.default_effort, m.is_default]),
      [
        ["gemini-4-hydrogen", ["low", "medium", "high", "xhigh"], "high", true],
        ["gemini-4-neon", ["low", "medium", "high", "xhigh"], "high", undefined],
        ["gemini-4-carbon", ["low", "medium", "high"], "medium", undefined],
        ["claude-opus-5-5", ["low", "medium", "high"], "medium", undefined],
        ["gemini-pro-orchestrator-neon", [], undefined, undefined],
      ],
    );
    assert.equal(agent.spawned.length, 1);
  }
});

test("Gemini（agy）の実行: モデルを切り替えたあとの設定の選択肢で考える深さを決める（既定の違う Carbon に high を送り、選べない xhigh は持つ中でいちばん深い high に寄せ、深さのない Orchestrator には送らない）", async () => {
  const carbonHigh = multiModelAgent();
  await geminiProvider({ spawn: carbonHigh.spawn }).run(agyParams({ model: "gemini-4-carbon", effort: "high" }), recorder().cb, new AbortController().signal);
  assert.deepEqual(
    carbonHigh.requests.filter((r) => r.method === "session/set_config_option").map((r) => [r.params.configId, r.params.value]),
    [["model", "gemini-4-carbon"], ["thought_level", "high"]],
  );

  const carbonXhigh = multiModelAgent();
  await geminiProvider({ spawn: carbonXhigh.spawn }).run(agyParams({ model: "gemini-4-carbon", effort: "xhigh" }), recorder().cb, new AbortController().signal);
  assert.deepEqual(
    carbonXhigh.requests.filter((r) => r.method === "session/set_config_option").map((r) => [r.params.configId, r.params.value]),
    [["model", "gemini-4-carbon"], ["thought_level", "high"]],
  );

  const orch = multiModelAgent();
  await geminiProvider({ spawn: orch.spawn }).run(agyParams({ model: "gemini-pro-orchestrator-neon", effort: "high" }), recorder().cb, new AbortController().signal);
  assert.deepEqual(
    orch.requests.filter((r) => r.method === "session/set_config_option").map((r) => [r.params.configId, r.params.value]),
    [["model", "gemini-pro-orchestrator-neon"]],
  );
});
