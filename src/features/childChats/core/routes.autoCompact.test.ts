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
