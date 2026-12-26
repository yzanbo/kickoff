// 実行の受付（Runner）のテスト: 送信待ちから出した行は、発言を記録するまで保存した箱に残る（送る準備の途中でアプリが終わっても、文が消えず、二重にも送られない）
import assert from "node:assert/strict";
import { test } from "vitest";
import { createChatRunner } from "@/features/chat/core/run/runner";
import { gatedScript, ScriptedProvider } from "@/features/ai/core/testing";
import { settle } from "@shared/foundation/testing/async";
import { setupCore, until } from "@/app/core/testing/testCore";

const GATE = { kind: "test_gate", label: "テストの依頼", payload: {} };

/** 前の作業が終わり、次の行の照らし合わせ（送る準備）で止まっているチャット */
async function stuckInPreparation() {
  const { script, gates } = gatedScript();
  const core = setupCore(new ScriptedProvider(script));
  const { runner, store, project } = core;
  let pass = () => {};
  const passed = new Promise<void>((resolve) => (pass = resolve));
  let checking = false;
  runner.registerQueueGate({
    kind: "test_gate",
    check: async () => {
      checking = true;
      await passed;
      return { ok: true };
    },
  });
  const chat = await runner.start({ projectId: project.id, prompt: "はじめ" });
  await runner.message(chat.id, { text: "次の指示", when: "later" }, { gate: GATE });
  await until(() => gates.length === 1);
  gates[0]();
  await until(() => checking);
  /** 照らし合わせを通し、始まった作業を終わらせる */
  const finish = async () => {
    pass();
    await until(() => gates.length === 2);
    gates[1]();
    await until(() => !runner.isBusy(chat.id));
  };
  const saved = () => store.outbox.get(chat.id)?.later.map((m) => m.text) ?? [];
  const said = () => store.events.list(chat.id).flatMap((e) => (e.type === "user" ? [e.data.text] : []));
  return { ...core, chat, pass, finish, saved, said };
}

test("送る準備の途中で落ちる: 文は保存した箱に残り、前の作業は中断と数えず、起動したときに送信待ちとして聞く", async () => {
  const { store, runner, chat, approvals, providers, usage, finish, saved, said } = await stuckInPreparation();
  // 画面には送信中と作業中を出したまま、保存した箱には行がある
  const live = runner.live(chat.id);
  assert.deepEqual([live.queue.messages.length, live.queue.sending.map((m) => m.text), live.status], [0, ["次の指示"], "running"]);
  assert.deepEqual([saved(), said()], [["次の指示"], ["はじめ"]]);
  const interrupted = store.chats.recoverInterrupted("中断しました");
  assert.deepEqual(interrupted, []);
  const restarted = createChatRunner({ store, approvals, providers, usage, interrupted });
  assert.deepEqual(restarted.restartResumes().map((r) => [r.interrupted, r.queued, r.messages.map((m) => m.text)]), [[false, true, ["次の指示"]]]);
  await finish();
});

test("送る準備の途中でアプリを終える: 照らし合わせが済んでも始めず、行を残し、中断の印も付けない", async () => {
  const { store, runner, provider, pass, saved, said } = await stuckInPreparation();
  const before = provider.calls.length;
  runner.shutdown();
  pass();
  await settle();
  assert.equal(provider.calls.length, before);
  assert.deepEqual([saved(), said()], [["次の指示"], ["はじめ"]]);
  assert.deepEqual(store.chats.recoverInterrupted("中断しました"), []);
});

test("発言を記録したら、保存した箱から消える（知らせが届いたときには、もう消えている）", async () => {
  const { bus, finish, saved, said } = await stuckInPreparation();
  const seen: string[][] = [];
  bus.subscribe((e) => void (e.type === "chat_event" && e.event.type === "user" && seen.push(saved())));
  await finish();
  assert.deepEqual(seen, [[]]);
  assert.deepEqual([saved(), said()], [[], ["はじめ", "次の指示"]]);
});
