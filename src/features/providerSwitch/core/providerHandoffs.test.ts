// 作業の終わりの引き継ぎの行き先（届いた・受信不明・送る前に止まった）と、巻き戻したときの離れた AI のセッションの覚え
import assert from "node:assert/strict";
import { test } from "vitest";
import { ScriptedProvider } from "@/features/ai/core/testing";
import { setupCore } from "@/app/core/testing/testCore";
import { handoffAfterTurn, providerHandoffPortOf } from "./providerHandoffs";

test("引き継ぎの行き先: 送ったあとは届いたか受信不明、送る前に止まったら再試行待ち（記録した指示の送り直しかで分ける）", () => {
  assert.equal(handoffAfterTurn({ sent: true, completed: true, resend: false }), "complete");
  assert.equal(handoffAfterTurn({ sent: true, completed: false, resend: true }), "uncertain");
  assert.equal(handoffAfterTurn({ sent: false, completed: true, resend: true }), "block_before_send");
  assert.equal(handoffAfterTurn({ sent: false, completed: false, resend: false }), "block_ready");
});

test("巻き戻したら、消した記録まで引き継いだ離れた AI のセッションの覚えを捨て、それより前までのものは残す", () => {
  const { store, project } = setupCore(new ScriptedProvider(async () => ({ status: "completed", sessionId: "x" })));
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  store.chatProviderSessions.save(chat.id, "codex", "codex-1", 10);
  store.chatProviderSessions.save(chat.id, "gemini", "agy-1", 20);
  store.chatProviderSessions.save(chat.id, "cursor", "cursor-1", null);
  providerHandoffPortOf(store).rewound(chat.id, 15);
  assert.deepEqual(store.chatProviderSessions.list(chat.id).map((r) => r.provider), ["codex"]);
});
