// 出す箱から取り出して送っている途中の行: 保存する箱に元の列の先頭へ戻して書き、発言を記録したら（sending_done）消える
import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_OUTBOX, type Outbox } from "@shared/chat/outbox";
import { makeQueuedMessage } from "@shared/chat/testing";
import { savedBoxOf } from "./sending";
import { initialRunState, stopsMidWork } from "./state";
import { step } from "./step";
import type { ChatRunState, Env, RunEvent } from "./types";

const env: Env = { now: "2026-12-01T00:00:00.000Z", newId: () => "n1", shuttingDown: false, hasSession: true, hasTurnEndTasks: false, providerHandoff: null, providerHandoffQueued: [], preCompact: null, preCompactSent: false, autoResumeOnReconnect: true, chatFailed: false, trustHold: () => null, workplaceHeld: () => false, noteWait: () => null };
const row = (id: string) => makeQueuedMessage(id);
const idle = (box: Partial<Outbox>): ChatRunState => ({ ...initialRunState(), outbox: { ...EMPTY_OUTBOX, ...box } });
const run = (s: ChatRunState, ...events: RunEvent[]) => events.reduce((st, e) => step(st, e, env).state, s);
const ids = (box: Outbox) => ({ now: box.now.map((m) => m.id), later: box.later.map((m) => m.id), stops: box.stops });

test("送信待ちの順が来た行: メモリの箱からは出すが、保存する箱では先頭に残り、線も 1 つ下がる。記録したら消える", () => {
  const s = run(idle({ later: [row("a"), row("b")], stops: [1] }), { type: "send_next" });
  assert.deepEqual(ids(s.outbox), { now: [], later: ["b"], stops: [0] });
  assert.deepEqual(ids(savedBoxOf(s)), { now: [], later: ["a", "b"], stops: [1] });
  assert.equal(stopsMidWork(s), false);
  const done = run(s, { type: "sending_done" });
  assert.equal(savedBoxOf(done), done.outbox);
  assert.equal(done.sending, null);
});

test("預かりから出した行は預かりの先頭に、［すぐ送る］で出した行は送信待ちの先頭に残る", () => {
  const held = run({ ...idle({ now: [row("n1"), row("n2")], later: [row("a")] }), phase: { kind: "preparing", why: "move_workplace", stopRequested: false } }, { type: "prepared", next: "deliver" });
  assert.deepEqual(ids(held.outbox), { now: ["n2"], later: ["a"], stops: [] });
  assert.deepEqual(ids(savedBoxOf(held)), { now: ["n1", "n2"], later: ["a"], stops: [] });
  const picked = run(idle({ later: [row("a"), row("b")], paused: true }), { type: "queue_send", mode: "now", id: "b" });
  assert.deepEqual(ids(picked.outbox).later, ["a"]);
  assert.deepEqual([ids(savedBoxOf(picked)).later, savedBoxOf(picked).paused], [["b", "a"], true]);
});

test("送信待ちに入れずに新しく送った指示は、保存する箱に入れない（途中で止まったら、続けるかを聞く）", () => {
  const s = run(idle({ later: [row("a")], paused: true }), { type: "send", when: "now", message: { text: "新しく", options: {}, attachments: [], marks: {} } });
  assert.equal(s.sending, null);
  assert.deepEqual(ids(savedBoxOf(s)).later, ["a"]);
  assert.equal(stopsMidWork(s), true);
});

test("止めるよう頼まれたら、取り出した列の先頭へ戻す", () => {
  const sent = run(idle({ later: [row("a"), row("b")], stops: [1] }), { type: "send_next" });
  const back = run(sent, { type: "queue_restore_head", item: row("a") });
  assert.deepEqual([ids(back.outbox), back.sending, back.phase.kind], [{ now: [], later: ["a", "b"], stops: [1] }, null, "idle"]);
});
