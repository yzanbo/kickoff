// Copilot の 1 回問い合わせ（askDefault / モデル・推論の深さ対応判定 / ランタイム単一起動キャッシュ）を偽のクライアントで確かめる
import assert from "node:assert/strict";
import { test } from "vitest";
import { fakeCopilotClient, type FakeCopilotSession } from "@/features/ai/core/testing/fakeCopilotClient";
import { CopilotProvider } from "./provider";
import type { ModelInfo, SessionConfig } from "./sdk";

const configOf = (s: FakeCopilotSession) => s.config as SessionConfig;

function copilotModel(id: string, name: string, multiplier: number, reasoningEffort: boolean, supportedReasoningEfforts?: string[]): ModelInfo {
  return {
    id,
    name,
    capabilities: { supports: { vision: false, reasoningEffort }, limits: { max_context_window_tokens: 1 } },
    billing: { multiplier },
    ...(supportedReasoningEfforts ? { supportedReasoningEfforts } : {}),
  };
}

test("ask: 初回は同一クライアント内で listModels を 1 回だけ呼び、capabilities.supports.reasoningEffort に応じて深さを渡す", async () => {
  const fake = fakeCopilotClient();
  let clientStarts = 0;
  let listCalls = 0;
  const factory: typeof fake.factory = (opts) => {
    clientStarts++;
    const c = fake.factory(opts);
    return {
      ...c,
      listModels: async () => {
        listCalls++;
        return c.listModels();
      },
    };
  };
  fake.models = [
    copilotModel("expensive", "Expensive", 2, true, ["low", "medium", "high"]),
    copilotModel("cheap-effort", "Cheap Effort", 0, true, ["low", "medium", "high"]),
    copilotModel("no-effort", "No Effort", 1, false, ["low"]),
  ];
  fake.onSend = (s) => {
    s.emit("assistant.message", { content: "ok", messageId: "m1" });
    s.idle();
  };

  const provider = new CopilotProvider({ clientFactory: factory });
  // 初回 ask はキャッシュ空のため同一 client 上で 1 度だけ起動・一覧取得・質問する
  assert.equal(await provider.ask("1回目"), "ok");
  assert.equal(clientStarts, 1);
  assert.equal(listCalls, 1);

  // 2 回目以降（askDefault と明示指定）はキャッシュ済みの一覧を使う
  assert.deepEqual(await provider.askDefault(), { model: "cheap-effort", model_label: "Cheap Effort", effort: "low" });
  assert.equal(listCalls, 1);

  await provider.ask("明示・対応", { modelId: "expensive", effort: "high" });
  await provider.ask("明示・非対応", { modelId: "no-effort", effort: "high" });
  assert.equal(listCalls, 1);

  assert.equal(configOf(fake.sessions[0]!).model, "cheap-effort");
  assert.equal(configOf(fake.sessions[0]!).reasoningEffort, "low");
  assert.equal(configOf(fake.sessions[1]!).model, "expensive");
  assert.equal(configOf(fake.sessions[1]!).reasoningEffort, "high");
  assert.equal(configOf(fake.sessions[2]!).model, "no-effort");
  assert.equal(configOf(fake.sessions[2]!).reasoningEffort, undefined);
});

test("askDefault と ask: 最安モデルが reasoningEffort 非対応なら effort: null を返し reasoningEffort を渡さない", async () => {
  const fake = fakeCopilotClient();
  fake.models = [
    copilotModel("cheap-no-effort", "Cheap No Effort", 0, false, ["low"]),
    copilotModel("pricy-effort", "Pricy Effort", 1, true, ["low", "high"]),
  ];
  fake.onSend = (s) => {
    s.emit("assistant.message", { content: "ok", messageId: "m1" });
    s.idle();
  };

  const provider = new CopilotProvider({ clientFactory: fake.factory });
  assert.deepEqual(await provider.askDefault(), { model: "cheap-no-effort", model_label: "Cheap No Effort", effort: null });
  assert.equal(await provider.ask("1プッシュ"), "ok");
  assert.equal(configOf(fake.sessions[0]!).model, "cheap-no-effort");
  assert.equal(configOf(fake.sessions[0]!).reasoningEffort, undefined);
});
