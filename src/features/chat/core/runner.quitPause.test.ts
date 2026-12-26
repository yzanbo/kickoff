// 実行の受付（Runner）のテスト: 終えたあと仕事が済むのを待つ間（⌘Q）、作業を止めておき、開き直したら続けるかを聞く
import assert from "node:assert/strict";
import { test } from "vitest";
import { QUITTING_NOTE } from "@/features/chat/core/run/quitPause";
import { gatedScript, ScriptedProvider, type Script } from "@/features/ai/core/testing";
import { settle } from "@shared/foundation/testing/async";
import { setupCore, until } from "@/app/core/testing/testCore";

const setup = (script: Script) => setupCore(new ScriptedProvider(script));

test("終えるのを待つ間: 動いている作業を止め、送信待ちも新しい指示も始めない。開き直したら、続けるかを聞く", async () => {
  const { gates, script } = gatedScript();
  const { store, runner, provider, project } = setup(script);
  const chat = await runner.start({ projectId: project.id, prompt: "1" });
  await until(() => gates.length === 1);
  await runner.message(chat.id, { text: "2", when: "later" });

  runner.pauseForQuit(true);
  await until(() => !runner.isBusy(chat.id));
  await settle();
  assert.equal(provider.calls.length, 1);
  // そのまま終われば、次の起動で聞く
  assert.deepEqual(store.chats.recoverInterrupted("中断しました"), [chat.id]);
  await assert.rejects(async () => runner.message(chat.id, { text: "3" }), new RegExp(QUITTING_NOTE));
  // 待っている間は、まだ聞かない（ウィンドウは隠れている）
  assert.deepEqual(runner.restartResumes(), []);

  runner.pauseForQuit(false);
  assert.deepEqual(
    runner.restartResumes().map((r) => [r.chat_id, r.interrupted, r.queued, r.messages.map((m) => m.text)]),
    [[chat.id, true, true, ["2"]]],
  );
  await settle();
  assert.equal(provider.calls.length, 1);
  await runner.resolveRestartResumes([{ chatId: chat.id, action: "continue" }]);
  await until(() => gates.length === 2);
  assert.match(provider.calls[1].prompt, /止まったところから/);
  gates[1]();
  await until(() => gates.length === 3);
  assert.equal(provider.calls[2].prompt, "2");
  gates[2]();
  await until(() => !runner.isBusy(chat.id));
});

test("終えるのを待つ間: 止め終わる前に開き直しても、止まってから聞く。作業していなかったチャットには聞かず、すぐ送れる", async () => {
  const stops: (() => void)[] = [];
  // 止めるよう頼まれても、すぐには終わらない
  const { runner, provider, project } = setup((params, _cb, signal) =>
    params.prompt === "すぐ"
      ? Promise.resolve({ status: "completed", sessionId: "q" })
      : new Promise((resolve) => signal.addEventListener("abort", () => stops.push(() => resolve({ status: "cancelled", sessionId: "s" })), { once: true })),
  );
  const idle = await runner.start({ projectId: project.id, prompt: "すぐ" });
  await until(() => !runner.isBusy(idle.id));
  const busy = await runner.start({ projectId: project.id, prompt: "1" });
  await until(() => provider.calls.length === 2);

  runner.pauseForQuit(true);
  await until(() => stops.length === 1);
  runner.pauseForQuit(false);
  assert.deepEqual(runner.restartResumes(), []);
  stops[0]();
  await until(() => runner.restartResumes().length === 1);
  assert.equal(runner.restartResumes()[0].chat_id, busy.id);
  await runner.message(idle.id, { text: "すぐ" });
  await until(() => provider.calls.length === 3 && !runner.isBusy(idle.id));
});

test("終えるのを待つ間: 止めるより先に最後まで終わった作業は、続けるかを聞かない", async () => {
  const { store, runner, provider, project } = setup((_params, _cb, signal) => new Promise((resolve) => signal.addEventListener("abort", () => resolve({ status: "completed", sessionId: "s" }), { once: true })));
  const chat = await runner.start({ projectId: project.id, prompt: "1" });
  await until(() => provider.calls.length === 1);
  runner.pauseForQuit(true);
  await until(() => !runner.isBusy(chat.id));
  await settle();
  assert.equal(store.chats.get(chat.id)?.status, "completed");
  assert.deepEqual(store.chats.recoverInterrupted("中断しました"), []);
  runner.pauseForQuit(false);
  assert.deepEqual(runner.restartResumes(), []);
});

test("終えるのを待つ間に作ったチャットは、送信待ちに留めて始めない。開き直したら送る", async () => {
  const { runner, provider, project } = setup(async () => ({ status: "completed", sessionId: "s" }));
  runner.pauseForQuit(true);
  const chat = await runner.start({ projectId: project.id, prompt: "1" });
  await settle();
  assert.equal(provider.calls.length, 0);
  assert.deepEqual(runner.live(chat.id).queue.messages.map((m) => m.text), ["1"]);
  runner.pauseForQuit(false);
  await until(() => provider.calls.length === 1 && !runner.isBusy(chat.id));
});
