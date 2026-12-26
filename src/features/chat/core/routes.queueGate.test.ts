// API のテスト: 印のある指示の送る直前の照らし合わせ。新しく送った指示は 409 で何も残さず、送信待ちから出した行は外してチャットに知らせを残し、次を送る（保留しない）。
// 人が送信待ちから消した印のある行は、印を登録した機能に知らせる
import assert from "node:assert/strict";
import { test } from "vitest";
import type { QueuedMessage } from "@shared/chat/types";
import { setup, until } from "@/app/core/testing/testServer";

const meta = { kind: "test_gate", label: "テストの依頼", payload: {} };
const NOTICE = "テストの古い依頼を、送信待ちから外しました";

/** 照らし合わせでいつも止める印を登録したチャット（最初の作業が終わって空いている） */
async function setupGatedChat(hold = false) {
  const t = setup({ features: ["chat", "queue"] });
  const removed: QueuedMessage[] = [];
  t.runner.registerQueueGate({
    kind: "test_gate",
    check: async () => ({ ok: false, reason: "照らし合わせで止めました", notice: NOTICE, hold }),
    onRemoved: (item) => void removed.push(item),
  });
  const chatId: number = (await t.api("POST /api/projects/:projectId/chats", { params: { projectId: t.project.id }, body: { text: "1" } })).body.id;
  await until(() => !t.runner.isBusy(chatId));
  /** いまの送信待ち */
  const queue = async () => t.runner.queueState(chatId);
  /** チャットに残った知らせの文 */
  const notices = () => t.store.events.list(chatId).flatMap((e) => (e.type === "notice" ? [(e.data as { message: string }).message] : []));
  return { ...t, chatId, queue, notices, removed };
}

test("照らし合わせで止まった新しい送信: 送信待ちに何も残さずに 409 で断り、チャットは空いたまま（知らせも残さない）", async () => {
  const { runner, chatId, queue, provider, notices } = await setupGatedChat();
  await assert.rejects(runner.message(chatId, { text: "新しい依頼", when: "later" }, { gate: meta, queueBehindExisting: true }), /照らし合わせで止めました/);
  assert.deepEqual((await queue()).messages, []);
  assert.equal(runner.isBusy(chatId), false);
  assert.equal(provider.prompts.length, 1);
  assert.deepEqual(notices(), []);
});

test("送信待ちの先頭の行が照らし合わせで止まったら、外して知らせを残し、後ろの行を送る（先頭で止まらない）", async () => {
  const { runner, chatId, queue, provider, notices } = await setupGatedChat();
  const gated = await runner.message(chatId, { text: "古い依頼", when: "later", hold: true }, { gate: meta });
  const plain = await runner.message(chatId, { text: "ふつうの指示", when: "later", hold: true });
  assert.deepEqual((await queue()).messages.map((m) => m.id), [gated.id, plain.id]);
  await runner.queueSend(chatId, { mode: "in_order" });
  await until(() => provider.prompts.length === 2 && !runner.isBusy(chatId));
  assert.match(provider.prompts[1], /ふつうの指示/);
  assert.deepEqual((await queue()).messages, []);
  assert.deepEqual(notices(), [NOTICE]);
});

test("照らし合わせで止まる送信待ちの行の［すぐ送る］: 行を外して知らせを残し、知らせの文で 409 を返す", async () => {
  const { api, runner, chatId, queue, provider, notices, removed } = await setupGatedChat();
  const queued = await runner.message(chatId, { text: "待ちの依頼", when: "later", hold: true }, { gate: meta });
  assert.equal(queued.result, "queued");
  const res = await api("POST /api/chats/:chatId/queue/send", { params: { chatId }, body: { mode: "now", ids: [queued.id!] } });
  assert.equal(res.status, 409);
  assert.match(JSON.stringify(res.body), /テストの古い依頼を、送信待ちから外しました/);
  assert.deepEqual((await queue()).messages, []);
  assert.deepEqual(notices(), [NOTICE]);
  assert.equal(provider.prompts.length, 1);
  // 照らし合わせで外したのは人が消したのではないので、消した知らせは出さない
  assert.deepEqual(removed, []);
});

test("人が送信待ちから消した印のある行（1 件ずつ・全部）だけを、印を登録した機能に知らせる", async () => {
  const { api, runner, chatId, removed } = await setupGatedChat();
  const a = await runner.message(chatId, { text: "依頼 A", when: "later", hold: true }, { gate: meta });
  const plain = await runner.message(chatId, { text: "ふつうの指示", when: "later", hold: true });
  const b = await runner.message(chatId, { text: "依頼 B", when: "later", hold: true }, { gate: meta });
  const remove = await api("POST /api/chats/:chatId/queue", { params: { chatId }, body: { commands: [{ op: "remove", ids: [a.id!, plain.id!] }] } });
  assert.equal(remove.status, 200);
  assert.deepEqual(removed.map((m) => m.id), [a.id]);
  const clear = await api("POST /api/chats/:chatId/queue", { params: { chatId }, body: { commands: [{ op: "clear" }] } });
  assert.equal(clear.status, 200);
  assert.deepEqual(removed.map((m) => m.id), [a.id, b.id]);
});

test("いまは送れないだけの行（hold）は、外さずに先頭へ戻して送信待ちを止める。後ろの行も送らず、新しく送った指示は 409 で断る", async () => {
  const { runner, chatId, queue, provider, notices, removed } = await setupGatedChat(true);
  const gated = await runner.message(chatId, { text: "待つ依頼", when: "later", hold: true }, { gate: meta });
  const plain = await runner.message(chatId, { text: "ふつうの指示", when: "later", hold: true });
  await runner.queueSend(chatId, { mode: "in_order" });
  await until(() => notices().length === 1 && !runner.isBusy(chatId));
  assert.deepEqual((await queue()).messages.map((m) => m.id), [gated.id, plain.id]);
  assert.notEqual((await queue()).paused, null);
  assert.deepEqual([notices(), provider.prompts.length, removed], [[NOTICE], 1, []]);
  await assert.rejects(runner.message(chatId, { text: "新しい依頼" }, { gate: meta }), /照らし合わせで止めました/);
  assert.equal((await queue()).messages.length, 2);
});
