import assert from "node:assert/strict";
import { test } from "vitest";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { EMPTY_QUEUE_STATE, type QueueState } from "@shared/chat/chatLive";
import type { QueueCommand } from "@shared/chat/queueCommand";
import { newReservation } from "@shared/chat/reservation";
import { makeQueuedMessage } from "@shared/chat/testing";
import { createQueueController, queueViewOf } from "./queueController";
import { queuedHint } from "./queuedHint";

const stateOf = (ids: string[], stops: number[] = []): QueueState => ({ ...EMPTY_QUEUE_STATE, messages: ids.map((id) => makeQueuedMessage(id)), stops });

/** 偽の送り先: 送った命令を覚え、resolve / reject を外から決める */
function setup() {
  const clock = createFakeScheduler();
  const calls: { commands: QueueCommand[]; resolve: () => void; reject: (e: unknown) => void }[] = [];
  const failures: unknown[] = [];
  const c = createQueueController({
    run: (commands) => new Promise<void>((resolve, reject) => void calls.push({ commands, resolve, reject })),
    send: () => Promise.resolve(),
    failed: (e) => void failures.push(e),
    timers: clock,
  });
  return { c, calls, failures, clock };
}

test("並べ替えは応答を待たずに出し、応答が届いてコアの並びが変わったら先回りを捨てる", async () => {
  const { c, calls } = setup();
  const before = stateOf(["a", "b", "c"]);
  c.settle(before);
  const done = c.run({ op: "move", ids: ["c"], to: { index: 0 } });
  assert.deepEqual(queueViewOf(before, c.pending()).messages.map((m) => m.id), ["c", "a", "b"]);
  calls[0].resolve();
  assert.equal(await done, true);
  // 応答が届いてもコアの並びが同じ間は先回りを残す（知らせが遅れても前の並びに戻して見せない）
  assert.equal(c.pending().length, 1);
  c.settle(stateOf(["c", "a", "b"]));
  assert.equal(c.pending().length, 0);
});

test("失敗したら先回りを戻して知らせる・応答がなくてもしばらくで戻す", async () => {
  const { c, calls, failures, clock } = setup();
  c.settle(stateOf(["a", "b"]));
  const done = c.run({ op: "set_stops", stops: [1] });
  calls[0].reject(new Error("x"));
  assert.equal(await done, false);
  assert.equal(c.pending().length, 0);
  assert.equal(failures.length, 1);
  void c.run({ op: "set_stops", stops: [0] });
  assert.equal(c.pending().length, 1);
  clock.advance(3000);
  assert.equal(c.pending().length, 0);
});

test("印の線を続けて 2 回足すと 2 本になる（2 回目は先回りした並びから作る）", () => {
  const { c, calls } = setup();
  const state = stateOf(["a", "b"]);
  c.settle(state);
  for (let i = 0; i < 2; i++) void c.run({ op: "set_stops", stops: [0, ...queueViewOf(state, c.pending()).stops] });
  assert.deepEqual(calls.map((x) => x.commands[0]), [
    { op: "set_stops", stops: [0] },
    { op: "set_stops", stops: [0, 0] },
  ]);
  assert.deepEqual(queueViewOf(state, c.pending()).stops, [0, 0]);
});

test("消す命令は先回りしない", () => {
  const { c } = setup();
  void c.run({ op: "remove", ids: ["a"] });
  assert.equal(c.pending().length, 0);
});

test("止まった作業を再開している間だけ止めているなら、画面では止めていることにしない（終われば続けて送るため）", () => {
  const state = { ...stateOf(["a"]), paused: true };
  assert.deepEqual([queueViewOf(state, []).paused, queueViewOf({ ...state, paused_until_end: true }, []).paused], [true, false]);
});

test("いまの作業が終われば自動で移る予約の間は、見出しも「順に送ります」（画面の送信待ちが、コアの見込みを落とさない）", () => {
  const stopped = { ...makeQueuedMessage("予約"), move: { ...newReservation({ to: { kind: "main", branch: null, base: null, path: null, label: "本体" }, from: "/wt", carry: false, new_chat: false, move_only: false }), wait: "stopped" as const } };
  const hintOf = (patch: Partial<QueueState>) => {
    const view = queueViewOf({ ...EMPTY_QUEUE_STATE, messages: [stopped], ...patch }, []);
    return queuedHint(view, { busy: true, collapsed: false, head: view.messages.at(0) }).text;
  };
  assert.deepEqual([hintOf({ reserved_follows: true }), hintOf({})], ["終わったら順に送ります", "予約の答えを待っています"]);
});
