// ACP の初期化時・設定切り替え時の実行モデル・推論の深さ通知（途中通知の抑止、通知調整値の優先、未確認時の非補完）
import assert from "node:assert/strict";
import { test } from "vitest";
import { recorder } from "@/features/ai/core/providers/testing/contract";
import { agyAgent, agyParams, onPrompt, update } from "@/features/ai/core/providers/testing/acp";
import { geminiProvider } from "@/features/ai/core/providers/gemini/provider";

const modelOpt = (cur: string) => ({
  id: "model",
  name: "Model",
  category: "model",
  type: "select",
  currentValue: cur,
  options: [
    { value: "gemini-4-neon", name: "Gemini 4 Neon" },
    { value: "gemini-pro-orchestrator-neon", name: "Orchestrator" },
  ],
});
const thoughtOpt = (cur: string, vals = ["low", "medium", "high", "xhigh"]) => ({
  id: "thought_level",
  name: "Thinking Level",
  category: "thought_level",
  type: "select",
  currentValue: cur,
  options: vals.map((v) => ({ value: v, name: v })),
});

test("ACP 初期化: init 前の config_option_update から途中の深さを記録せず、深さなしモデルへ切り替えたときに残さない", async () => {
  const agent = agyAgent();
  agent.handle("session/new", () => ({ sessionId: "ses-1", configOptions: [modelOpt("gemini-4-neon"), thoughtOpt("high")] }));
  agent.handle("session/set_config_option", (p, s) => {
    if (p.configId === "model") {
      // モデル切り替え途中に旧 deep 状態を含む通知が先行してから、深さなしモデル選択肢へ落ち着く
      update(s, { sessionUpdate: "config_option_update", configOptions: [modelOpt("gemini-4-neon"), thoughtOpt("xhigh")] });
      return { configOptions: [modelOpt("gemini-pro-orchestrator-neon")] };
    }
    return { configOptions: [] };
  });
  const rec = recorder();
  await geminiProvider({ spawn: agent.spawn }).run(
    agyParams({ model: "gemini-pro-orchestrator-neon", effort: "high", sandbox: null }),
    rec.cb,
    new AbortController().signal,
  );
  assert.deepEqual(rec.events.filter((e) => e.type === "init" || e.type === "effort"), [
    { type: "init", session_id: "ses-1", model: "gemini-pro-orchestrator-neon", permission_mode: "default", effort: null },
  ]);
});

test("ACP 初期化: set_config_option(thought_level) 応答が空でも、途中の config_option_update で届いた調整値を effortSent で上書きしない", async () => {
  const agent = agyAgent();
  agent.handle("session/new", () => ({ sessionId: "ses-1", configOptions: [modelOpt("gemini-4-neon"), thoughtOpt("low")] }));
  agent.handle("session/set_config_option", (_p, s) => {
    update(s, { sessionUpdate: "config_option_update", configOptions: [modelOpt("gemini-4-neon"), thoughtOpt("medium")] });
    return { configOptions: [] };
  });
  const rec = recorder();
  await geminiProvider({ spawn: agent.spawn }).run(agyParams({ model: null, effort: "xhigh", sandbox: null }), rec.cb, new AbortController().signal);
  assert.deepEqual(rec.events.filter((e) => e.type === "init" || e.type === "effort"), [
    { type: "init", session_id: "ses-1", model: "gemini-4-neon", permission_mode: "default", effort: "medium" },
    { type: "effort", level: "medium" },
  ]);
});

test("ACP 初期化: 選択肢が空または model 切替応答が空・通知なしのとき、未確認の選択値や旧モデルを init に出さない", async () => {
  // 1) session/resume で選択肢が空: params.model を補わない
  const resumeEmpty = agyAgent({ sessionCapabilities: { resume: {} } });
  resumeEmpty.handle("session/resume", () => ({ sessionId: "ses-r", configOptions: [] }));
  const recEmpty = recorder();
  await geminiProvider({ spawn: resumeEmpty.spawn }).run(
    agyParams({ resumeSessionId: "ses-r", model: "gemini-4-neon", effort: "high", sandbox: null }),
    recEmpty.cb,
    new AbortController().signal,
  );
  assert.deepEqual(recEmpty.events.filter((e) => e.type === "init" || e.type === "effort"), [
    { type: "init", session_id: "ses-r", permission_mode: "default", effort: null },
  ]);

  // 2) set_config_option(model) が空応答・config_option_update なし: 旧モデルを出さない
  const modelEmpty = agyAgent();
  modelEmpty.handle("session/new", () => ({ sessionId: "ses-m", configOptions: [modelOpt("gemini-4-neon"), thoughtOpt("high")] }));
  modelEmpty.handle("session/set_config_option", () => ({ configOptions: [] }));
  const recStale = recorder();
  await geminiProvider({ spawn: modelEmpty.spawn }).run(
    agyParams({ model: "gemini-pro-orchestrator-neon", effort: "high", sandbox: null }),
    recStale.cb,
    new AbortController().signal,
  );
  assert.deepEqual(recStale.events.filter((e) => e.type === "init" || e.type === "effort"), [
    { type: "init", session_id: "ses-m", permission_mode: "default", effort: null },
  ]);
});

test("ACP 実行中と手動圧縮: init 後の config_option_update は effort を記録し、手動圧縮では effort を記録しない", async () => {
  const agent = agyAgent();
  agent.handle("session/new", () => ({ sessionId: "ses-1", configOptions: [modelOpt("gemini-4-neon"), thoughtOpt("high")] }));
  onPrompt(agent, (s) => {
    update(s, { sessionUpdate: "config_option_update", configOptions: [modelOpt("gemini-4-neon"), thoughtOpt("low")] });
  });
  const rec = recorder();
  await geminiProvider({ spawn: agent.spawn }).run(agyParams({ model: null, effort: null, sandbox: null }), rec.cb, new AbortController().signal);
  assert.deepEqual(rec.events.filter((e) => e.type === "init" || e.type === "effort"), [
    { type: "init", session_id: "ses-1", model: "gemini-4-neon", permission_mode: "default", effort: "high" },
    { type: "effort", level: "high" },
    { type: "effort", level: "low" },
  ]);

  // 手動圧縮（compact: true）では effort 記録を出さない
  const compactAgent = agyAgent();
  compactAgent.handle("session/new", () => ({ sessionId: "ses-c", configOptions: [modelOpt("gemini-4-neon"), thoughtOpt("high")] }));
  const compactRec = recorder();
  await geminiProvider({ spawn: compactAgent.spawn }).run(
    agyParams({ compact: true, model: null, effort: null, sandbox: null }),
    compactRec.cb,
    new AbortController().signal,
  );
  assert.equal(compactRec.events.some((e) => e.type === "effort"), false);
});
