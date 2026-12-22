import assert from "node:assert/strict";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";

test("CLI の /usage: 実行中は預かり、引き継ぎの文は次の通常の指示に添える", async () => {
  const { api, store, project, runner, provider } = setup({ features: ["chat", "settings"] });
  Object.assign(provider, { isLocalCommand: (prompt: string) => prompt.trim() === "/usage" });
  const chat = store.chats.create({ project_id: project.id, provider: "gemini", title: "確認", status: "completed" });
  const params = { chatId: chat.id };

  const release = provider.hold();
  await api("POST /api/chats/:chatId/messages", { params, body: { text: "開始" } });
  await until(() => provider.prompts.length === 1);
  const sent = await api("POST /api/chats/:chatId/messages", { params, body: { text: "/usage", when: "now" } });
  assert.ok("result" in sent.body);
  assert.equal(sent.body.result, "held");
  assert.deepEqual(provider.told, []);
  release();
  await until(() => provider.prompts.length === 2 && !runner.isBusy(chat.id));

  store.events.add(chat.id, { type: "transcript_handoff", context: "会話の引き継ぎ", attachments: [] });
  await api("POST /api/chats/:chatId/messages", { params, body: { text: "/usage" } });
  await until(() => provider.prompts.length === 3 && !runner.isBusy(chat.id));
  assert.equal(provider.lastTurnContext, null);
  assert.equal(store.events.pendingHandoff(chat.id)?.context ?? null, "会話の引き継ぎ");
  await api("POST /api/chats/:chatId/messages", { params, body: { text: "続き" } });
  await until(() => provider.prompts.length === 4 && !runner.isBusy(chat.id));
  assert.equal(provider.lastTurnContext, "会話の引き継ぎ");
  assert.equal(store.events.pendingHandoff(chat.id)?.context ?? null, null);
});
