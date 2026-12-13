import assert from "node:assert/strict";
import { test } from "vitest";
import { PROVIDER_BASE_CHAT_OPTIONS } from "@shared/settings/types";
import { ScriptedProvider } from "@/features/ai/core/testing";
import { setupCore, testUploads, until } from "@/app/core/testing/testCore";
import type { TurnContributor } from "@/features/chat/core/run/turn/contributor";

test("Runner の切り替えは待っている指示の ID と停止状態を保存し、AI を起動しない", async () => {
  const provider = new ScriptedProvider(async () => ({ status: "completed", sessionId: "s" }));
  const { store, runner, project } = setupCore(provider, { uploads: testUploads() });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  await runner.message(chat.id, { text: "後で送る", options: { permission_mode: "auto" }, hold: true, when: "later" });
  await runner.queue(chat.id, [{ op: "set_paused", paused: true }]);
  const queued = runner.queueState(chat.id).messages[0];
  const result = await runner.switchProvider(chat.id, "claude", "codex");
  assert.equal(result.chat.provider, "codex");
  assert.equal(store.chatProviderHandoffs.get(chat.id)?.queueWasPaused, true);
  const event = store.events.get(store.chatProviderHandoffs.get(chat.id)!.eventId)!;
  assert.equal(event.type, "provider_switched");
  if (event.type !== "provider_switched") throw new Error("unexpected event");
  assert.deepEqual(event.data.queued_ids, [queued.id]);
  assert.equal(provider.calls.length, 0);
  assert.equal(runner.queueState(chat.id).messages.length, 1);
});

test("切り替え準備中の割り込み送信は待ちの指示を消さず、待ちが変われば切り替えを中止する", async () => {
  const provider = new ScriptedProvider(async () => ({ status: "completed", sessionId: "s" }));
  const originalStatus = provider.status.bind(provider);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  provider.status = async () => { await gate; return originalStatus(); };
  const { store, runner, project } = setupCore(provider, { uploads: testUploads() });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  await runner.message(chat.id, { text: "待つ", hold: true, when: "later" });
  await runner.queue(chat.id, [{ op: "set_paused", paused: true }]);
  const first = runner.queueState(chat.id).messages[0];
  const switching = runner.switchProvider(chat.id, "claude", "codex");
  await assert.rejects(runner.queueSend(chat.id, { mode: "now", ids: [first.id] }), /引き継ぎを確認/);
  await assert.rejects(runner.message(chat.id, { text: "いま", when: "now" }), /切り替え中/);
  await runner.message(chat.id, { text: "追加", hold: true, when: "later" });
  release();
  await assert.rejects(switching, /送信待ちやチャットの状態が変わった/);
  assert.equal(store.chats.get(chat.id)?.provider, "claude");
  assert.deepEqual(runner.queueState(chat.id).messages.map((m) => m.text), ["待つ", "追加"]);
});

test("切り替え先が使えなければ元の AI のままにする", async () => {
  const provider = new ScriptedProvider(async () => ({ status: "completed", sessionId: "s" }));
  const originalStatus = provider.status.bind(provider);
  provider.status = async () => ({ ...await originalStatus(), installed: false });
  const { store, runner, project } = setupCore(provider, { uploads: testUploads() });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  await assert.rejects(runner.switchProvider(chat.id, "claude", "codex"), /利用できません/);
  assert.equal(store.chats.get(chat.id)?.provider, "claude");
  assert.equal(store.chatProviderHandoffs.get(chat.id), undefined);
  assert.equal(runner.isBusy(chat.id), false);
});

test("切り替え中に増えた指示は、切り替え中止後に元の AI へ自動送信しない", async () => {
  const provider = new ScriptedProvider(async () => ({ status: "completed", sessionId: "s" }));
  const originalStatus = provider.status.bind(provider);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  provider.status = async () => { await gate; return originalStatus(); };
  const { store, runner, project } = setupCore(provider, { uploads: testUploads() });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "c", status: "completed" });
  const switching = runner.switchProvider(chat.id, "claude", "codex");
  await runner.message(chat.id, { text: "切り替え中の指示", when: "later" });
  release();
  await assert.rejects(switching, /送信待ちやチャットの状態が変わった/);
  assert.equal(runner.queueState(chat.id).paused, true);
  assert.equal(runner.queueState(chat.id).messages[0].text, "切り替え中の指示");
  assert.equal(provider.calls.length, 0);
});

test("AI の切り替えで前のセッションが消えていて新しいセッションに作り直したら、前のセッションに届けた様子の文脈も添え直す", async () => {
  let count = 0;
  const provider = new ScriptedProvider(async () => {
    count++;
    if (count === 2) return { status: "failed", sessionId: "codex-1", error: "セッションなし", resumeSessionMissing: true };
    return { status: "completed", sessionId: count === 1 ? "codex-1" : "codex-2", result: "完了" };
  });
  // いまの様子の文脈を出す contributor（家系の代わり）
  const family: TurnContributor = { name: "family", order: 10, contribute: () => ({ standingContext: { text: "家系の文脈", gone: "家系はもうない" } }) };
  const { store, runner, project } = setupCore(provider, { uploads: testUploads(), contributors: [family] });
  const chat = store.chats.create({ project_id: project.id, provider: "codex", title: "c", status: "completed" });
  await runner.message(chat.id, { text: "はじめ" });
  await until(() => !runner.isBusy(chat.id) && provider.calls.length === 1);
  assert.equal(provider.calls[0].turnContext, "家系の文脈");

  // Claude に替えて、送らずに Codex へ戻す（Codex の覚えた会話 codex-1 を続ける。覚えはまだ codex-1 に届けたまま）
  const switchTo = (from: "claude" | "codex", target: "claude" | "codex", context: string) => {
    const last = store.events.latestId(chat.id);
    store.providerSwitch.commit({ chatId: chat.id, expectedProvider: from, target, options: PROVIDER_BASE_CHAT_OPTIONS, context, state: "ready", error: null, attachments: [], expectedLastEventId: last, afterEventId: null, currentLastEventId: last, queueWasPaused: false });
  };
  switchTo("codex", "claude", "Claude への引き継ぎ");
  switchTo("claude", "codex", "Codex への引き継ぎ");
  assert.equal(store.chats.get(chat.id)?.session_id, "codex-1");

  await runner.message(chat.id, { text: "続けて" });
  await until(() => !runner.isBusy(chat.id) && provider.calls.length === 3);
  // 届けたセッションの続きには添えない。消えていたので新しいセッションで動かし直す回は、包みの資料の前に添え直す
  assert.equal(provider.calls[1].resumeSessionId, "codex-1");
  assert.equal(provider.calls[1].turnContext, "Codex への引き継ぎ");
  assert.equal(provider.calls[2].resumeSessionId, null);
  assert.match(provider.calls[2].turnContext ?? "", /^家系の文脈\n\n/);

  // 最後に動かした回（新しいセッション codex-2）に届けたと覚えるので、次は添えない
  await runner.message(chat.id, { text: "もう一度" });
  await until(() => !runner.isBusy(chat.id) && provider.calls.length === 4);
  assert.equal(provider.calls[3].resumeSessionId, "codex-2");
  assert.equal(provider.calls[3].turnContext, null);
});
