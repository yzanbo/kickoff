import assert from "node:assert/strict";
import { test } from "vitest";
import type { LeaveRequest } from "@shared/foundation/ipc";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { createLeaveCalls, RECEIVE_LIMIT_MS, RESEND_MS, STALL_LIMIT_MS, type LeaveOutcome, type LeaveStall, type StallChoice } from "./leaveCalls";

const FLUSH: LeaveRequest = { kind: "flush" };

/** 送ったものと、進まないと聞いた回数を覚える（choices は聞かれたときの答えを順に） */
function setup({ ready = () => true, choices = [] }: { ready?: () => boolean; choices?: StallChoice[] } = {}) {
  const clock = createFakeScheduler();
  const sent: { window: number; id: number }[] = [];
  const stalls: LeaveStall[] = [];
  const calls = createLeaveCalls({
    send: (window, id) => void sent.push({ window, id }),
    ready,
    stalled: (_window, why, signal) => {
      stalls.push(why);
      const choice = choices.shift();
      return choice ? Promise.resolve(choice) : new Promise((resolve) => signal.addEventListener("abort", () => resolve("wait")));
    },
    timers: clock,
  });
  const start = (window = 1) => {
    const got: LeaveOutcome[] = [];
    const done = calls.call(window, FLUSH).then((o) => void got.push(o));
    return { got, done, id: () => sent.findLast((s) => s.window === window)!.id };
  };
  /** 時計を進め、選んだ答えの約束を流す */
  const pass = async (ms: number) => {
    for (let left = ms; left > 0; left -= RESEND_MS) {
      clock.advance(Math.min(left, RESEND_MS));
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  return { clock, sent, stalls, calls, start, pass };
}

test("返事が来るまで同じ番号で送り直し、受け取ったら送り直さない。済んだら待つタイマーを残さない", async () => {
  const t = setup();
  const c = t.start();
  await t.pass(RESEND_MS * 2);
  assert.equal(t.sent.length, 3);
  assert.equal(new Set(t.sent.map((s) => s.id)).size, 1);
  t.calls.reply(1, c.id(), { state: "working" });
  await t.pass(RESEND_MS * 2);
  assert.equal(t.sent.length, 3);
  t.calls.reply(1, c.id(), { state: "done", result: { kind: "ok" } });
  await c.done;
  assert.deepEqual(c.got, [{ kind: "done", result: { kind: "ok" } }]);
  assert.equal(t.clock.pending.timers, 0);
});

test("受け取った返事がなければ聞き、「待つ」なら数え直し、「進む」ならそのウィンドウを飛ばす", async () => {
  const t = setup({ choices: ["wait", "skip"] });
  const c = t.start();
  await t.pass(RECEIVE_LIMIT_MS);
  assert.deepEqual(t.stalls, ["silent"]);
  assert.deepEqual(c.got, []);
  await t.pass(RECEIVE_LIMIT_MS + RESEND_MS);
  assert.deepEqual(t.stalls, ["silent", "silent"]);
  assert.deepEqual(c.got, [{ kind: "skip" }]);
});

test("受け取ったのに進まなければ聞く。利用者の答えを待っている間は聞かない", async () => {
  const t = setup({ choices: ["cancel"] });
  const c = t.start();
  t.calls.reply(1, c.id(), { state: "waiting" });
  await t.pass(STALL_LIMIT_MS * 4);
  assert.deepEqual(t.stalls, []);
  t.calls.reply(1, c.id(), { state: "working" });
  await t.pass(STALL_LIMIT_MS - RESEND_MS);
  assert.deepEqual(t.stalls, []);
  await t.pass(RESEND_MS * 2);
  assert.deepEqual(t.stalls, ["stuck"]);
  assert.deepEqual(c.got, [{ kind: "cancel" }]);
});

test("聞いている間に返事が来たら、聞くのをやめて済ませる", async () => {
  const t = setup();
  const c = t.start();
  await t.pass(RECEIVE_LIMIT_MS);
  assert.deepEqual(t.stalls, ["silent"]);
  t.calls.reply(1, c.id(), { state: "done", result: { kind: "ok" } });
  await c.done;
  assert.equal(c.got[0].kind, "done");
});

test("読み込み中は送らずに待ち、読み込みの時間は返事の上限に数えない", async () => {
  let ready = false;
  const t = setup({ ready: () => ready });
  const c = t.start();
  await t.pass(RECEIVE_LIMIT_MS * 2);
  assert.deepEqual([t.sent.length, t.stalls.length], [0, 0]);
  ready = true;
  await t.pass(RESEND_MS * 2);
  assert.equal(t.sent.length > 0, true);
  assert.deepEqual(t.stalls, []);
  t.calls.lost(1);
  await c.done;
  assert.deepEqual(c.got, [{ kind: "lost" }]);
});

test("ほかのウィンドウからの返事は受けず、ウィンドウがなくなったらその分だけ、やめたら全部を終える", async () => {
  const t = setup();
  const one = t.start(1);
  const two = t.start(2);
  t.calls.reply(2, one.id(), { state: "done", result: { kind: "ok" } });
  t.calls.lost(1);
  await one.done;
  assert.deepEqual(one.got, [{ kind: "lost" }]);
  assert.deepEqual(two.got, []);
  t.calls.cancelAll();
  await two.done;
  assert.deepEqual(two.got, [{ kind: "cancel" }]);
});

test("画面の中で失敗したら、済んだことにせず聞く。「もう一度」なら新しい番号で頼み直す", async () => {
  const t = setup({ choices: ["wait", "cancel"] });
  const c = t.start();
  const first = c.id();
  t.calls.reply(1, first, { state: "done", result: { kind: "failed" } });
  await t.pass(RESEND_MS);
  assert.deepEqual(t.stalls, ["failed"]);
  assert.notEqual(c.id(), first);
  t.calls.reply(1, c.id(), { state: "done", result: { kind: "failed" } });
  await c.done;
  assert.deepEqual(c.got, [{ kind: "cancel" }]);
  assert.equal(t.clock.pending.timers, 0);
});

test("聞き方を渡した頼みは、進まなくてもダイアログを出さない", async () => {
  const t = setup();
  const got = t.calls.call(1, FLUSH, async () => "cancel");
  await t.pass(RECEIVE_LIMIT_MS);
  assert.deepEqual(await got, { kind: "cancel" });
  assert.deepEqual(t.stalls, []);
});
