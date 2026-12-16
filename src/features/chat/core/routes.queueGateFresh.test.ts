// API のテスト: 照合の印つきの指示が送る直前の照合で止まったとき。新しく送った指示は送信待ちに残さずに 409、送信待ちから出した行は保留にして残し 409
import assert from "node:assert/strict";
import { test } from "vitest";
import { setup, until } from "@/app/core/testing/testServer";

const meta = { kind: "test_gate", label: "テストの照合", payload: {} };

/** 照合でいつも止めるゲートを登録したチャット（最初の作業が終わって空いている） */
async function setupGatedChat() {
  const t = setup({ features: ["chat", "queue"] });
  t.runner.registerQueueGate({ kind: "test_gate", check: async () => ({ ok: false, reason: "照合で止めました" }) });
  const chatId: number = (await t.api("POST /api/projects/:projectId/chats", { params: { projectId: t.project.id }, body: { text: "1" } })).body.id;
  await until(() => !t.runner.isBusy(chatId));
  /** いまの送信待ち */
  const queue = async () => t.runner.queueState(chatId);
  return { ...t, chatId, queue };
}

test("照合で止まった新しい送信: 送信待ちに何も残さずに 409 で断り、チャットは空いたまま", async () => {
  const { runner, chatId, queue, provider } = await setupGatedChat();
  await assert.rejects(runner.message(chatId, { text: "新しい依頼", when: "later" }, { gate: meta, queueBehindExisting: true }), /照合で止めました/);
  const after = await queue();
  assert.deepEqual(after.messages, []);
  assert.equal(after.hold, null);
  assert.equal(runner.isBusy(chatId), false);
  assert.equal(provider.prompts.length, 1);
});

test("照合で止まった送信待ちの行の［すぐ送る］: 行を保留にして先頭に残し 409 で断る", async () => {
  const { api, runner, chatId, queue, provider } = await setupGatedChat();
  const queued = await runner.message(chatId, { text: "待ちの依頼", when: "later", hold: true }, { gate: meta });
  assert.equal(queued.result, "queued");
  const id = queued.id!;
  const res = await api("POST /api/chats/:chatId/queue/send", { params: { chatId }, body: { mode: "now", ids: [id] } });
  assert.equal(res.status, 409);
  const after = await queue();
  assert.deepEqual(after.messages.map((m) => m.id), [id]);
  assert.deepEqual(after.hold, { item_id: id, kind: "test_gate", reason: "照合で止めました" });
  assert.equal(provider.prompts.length, 1);
});
