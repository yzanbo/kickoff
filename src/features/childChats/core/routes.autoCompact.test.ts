// API のテスト: 分岐・子チャットの自動圧縮の上限
import assert from "node:assert/strict";
import { test } from "vitest";
import { setup } from "@/app/core/testing/testServer";
import { eventsOf, sendAndWait } from "@/features/chat/core/testing";

test("分岐したチャットは、元のチャットの自動圧縮の上限と実測を引き継ぐ", async () => {
  const ctx = setup({ features: ["childChats"] });
  const { api, store, project } = ctx;
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "1" });
  store.chats.update(chatId, { auto_compact_tokens: 200_000, context_window: 1_000_000, context_auto_compact_window: 200_000, context_auto_compact_threshold: 167_000, context_auto_compact_enabled: true });
  const result = (await eventsOf(ctx, chatId)).find((e) => e.type === "result")!;
  const forked = await api("POST /api/chats/:chatId/fork", { params: { chatId }, body: { event_id: result.id } });
  assert.equal(forked.body.auto_compact_tokens, 200_000);
  const { context_window, context_auto_compact_window, context_auto_compact_threshold, context_auto_compact_enabled } = forked.body;
  assert.deepEqual([context_window, context_auto_compact_window, context_auto_compact_threshold, context_auto_compact_enabled], [1_000_000, 200_000, 167_000, true]);
});

test("聞くことなしで開いた子チャットには、親と同じモデルのときだけコンテキストの上限を写し、自動圧縮の実測は写さない", async () => {
  const ctx = setup({ features: ["childChats"] });
  const { api, store, project } = ctx;
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "1" });
  store.chats.update(chatId, { model: "opus", context_window: 1_000_000, context_auto_compact_window: 400_000 });
  const open = async (model: string) => {
    const { body } = await api("POST /api/chats/:chatId/children", { params: { chatId }, body: { text: "", inherit: true, options: { model } } });
    return [body.model, body.context_window, body.context_auto_compact_window];
  };
  assert.deepEqual(await open("opus"), ["opus", 1_000_000, null]);
  assert.deepEqual(await open("sonnet"), ["sonnet", null, null]);
});

test("子チャットは、親の会話を引き継ぐときだけ親の自動圧縮の上限を引き継ぐ。選んだ値があればそれを使う", async () => {
  const ctx = setup({ features: ["childChats"] });
  const { api, store, project } = ctx;
  store.settings.update({ provider_chat_defaults: { claude: { ...store.settings.get().provider_chat_defaults.claude, auto_compact_tokens: 300_000 } } });
  const chatId = await sendAndWait(ctx, { projectId: project.id, text: "1" });
  store.chats.update(chatId, { auto_compact_tokens: 200_000 });
  const child = async (body: { text: string; inherit: boolean; provider?: "codex"; options?: { auto_compact_tokens: number | null } }) =>
    (await api("POST /api/chats/:chatId/children", { params: { chatId }, body })).body.auto_compact_tokens;
  assert.equal(await child({ text: "続き", inherit: true }), 200_000);
  assert.equal(await child({ text: "", inherit: true }), 200_000);
  assert.equal(await child({ text: "", inherit: true, options: { auto_compact_tokens: null } }), null);
  assert.equal(await child({ text: "続き", inherit: true, options: { auto_compact_tokens: 500_000 } }), 500_000);
  assert.equal(await child({ text: "新しく", inherit: false }), 300_000);
  assert.equal(await child({ text: "別の AI", inherit: true, provider: "codex" }), null);
});

test("親に引き継げる会話がまだなければ、子チャットの自動圧縮の上限は設定の既定", async () => {
  const ctx = setup({ features: ["childChats"] });
  const { api, store, project } = ctx;
  const parent = store.chats.create({ project_id: project.id, title: "まだ", provider: "claude", status: "completed", auto_compact_tokens: 200_000 });
  const { body } = await api("POST /api/chats/:chatId/children", { params: { chatId: parent.id }, body: { text: "続き", inherit: true } });
  assert.equal(body.auto_compact_tokens, null);
});
