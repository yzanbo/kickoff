// Codex の 1 回問い合わせ（askDefault / モデル・深さ指定 / モデル一覧 1 時間キャッシュ）を偽の app-server で確かめる
import assert from "node:assert/strict";
import { test } from "vitest";
import { fakeCodexServer, type FakeCodexServer } from "@/features/ai/core/testing/fakeStdioServer";
import type { CodexModel } from "./protocol";
import { CodexProvider } from "./provider";

function codexModel(model: string, displayName: string, efforts: string[], extra: Record<string, unknown> = {}): CodexModel {
  return {
    id: model,
    model,
    displayName,
    description: "",
    hidden: false,
    isDefault: false,
    defaultReasoningEffort: "medium",
    supportedReasoningEfforts: efforts.map((reasoningEffort) => ({ reasoningEffort, description: "" })),
    ...extra,
  };
}

function handleAskReply(server: FakeCodexServer, reply: string) {
  server.handle("turn/start", (p, s) => {
    const { threadId } = p as { threadId: string };
    setImmediate(() => {
      s.notify("item/completed", { threadId, item: { type: "agentMessage", id: "m1", text: reply } });
      s.notify("turn/completed", { threadId, turn: { id: "turn-1", status: "completed", error: null } });
    });
    return { turn: { id: "turn-1", status: "inProgress", error: null } };
  });
}

test("askDefault と ask: 軽量既定をキャッシュし、明示モデル・深さと深さ非対応モデルでの null 抑止を切り替える", async () => {
  const server = fakeCodexServer();
  const models: CodexModel[] = [
    codexModel("gpt-big", "GPT Big", ["low", "medium", "high"], { isDefault: true }),
    codexModel("gpt-mini", "GPT Mini", ["low", "medium"]),
    codexModel("gpt-no-effort", "No Effort", []),
  ];
  let modelListCalls = 0;
  server.handle("model/list", () => {
    modelListCalls++;
    return { data: models, nextCursor: null };
  });
  handleAskReply(server, "answer");

  const provider = new CodexProvider({ spawn: server.spawn });
  assert.deepEqual(await provider.askDefault(), { model: "gpt-mini", model_label: "GPT Mini", effort: "low" });
  assert.equal(modelListCalls, 1);

  // キャッシュ済みの一覧を使うため追加の model/list なしで 1 プッシュ既定と明示指定を実行できる
  assert.equal(await provider.ask("1プッシュ"), "answer");
  assert.equal(await provider.ask("明示", { modelId: "gpt-big", effort: "high" }), "answer");
  assert.equal(await provider.ask("深さ非対応", { modelId: "gpt-no-effort", effort: "low" }), "answer");
  assert.equal(modelListCalls, 1);

  const threadStarts = server.requests.filter((r) => r.method === "thread/start").map((r) => (r.params as { model: string | null }).model);
  const turnStarts = server.requests.filter((r) => r.method === "turn/start").map((r) => (r.params as { effort: string | null }).effort);
  assert.deepEqual(threadStarts, ["gpt-mini", "gpt-big", "gpt-no-effort"]);
  assert.deepEqual(turnStarts, ["low", "high", null]);
});
