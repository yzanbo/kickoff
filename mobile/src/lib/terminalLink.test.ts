import assert from "node:assert/strict";
import { test } from "vitest";
import { createSignal } from "@shared/foundation/signal";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import type { TerminalServerMessage } from "@shared/terminal/types";
import { createTerminalLink, type TerminalSocket } from "./terminalLink";

function setup() {
  const clock = createFakeScheduler();
  const opens = createSignal();
  const state = { kind: "open" };
  const sockets: (TerminalSocket & { sent: string[]; closed: number })[] = [];
  const statuses: string[] = [];
  const got: string[] = [];
  let there: () => Promise<boolean> = async () => true;
  const terminal = createTerminalLink(
    {
      link: { state, onOpen: (fn) => opens.subscribe(fn) },
      open: () => {
        const ws = { readyState: 1, onopen: null, onmessage: null, onclose: null, send: (d: string) => void ws.sent.push(d), close: () => void ws.closed++, sent: [] as string[], closed: 0 };
        sockets.push(ws);
        return ws;
      },
      exists: () => there(),
      onMessage: (m) => got.push(m.type),
      onStatus: (text) => statuses.push(text),
      timers: clock,
    },
    { cols: 40, rows: 20 },
  );
  const last = () => sockets.at(-1)!;
  const say = (m: TerminalServerMessage) => last().onmessage?.({ data: JSON.stringify(m) });
  const shown = () => (last().onopen?.(), say({ type: "snapshot", data: "$ " }));
  // exists の答えが届くまで
  const answered = () => new Promise((r) => setImmediate(r));
  return { clock, opens, state, sockets, statuses, got, terminal, last, say, shown, answered, exists: (fn: () => Promise<boolean>) => void (there = fn) };
}

test("切れたら間を空けてつなぎ直し、つながったらいまの大きさを伝えて知らせを消す", () => {
  const t = setup();
  t.shown();
  assert.deepEqual(t.last().sent, ['{"type":"resize","cols":40,"rows":20}']);
  t.last().onclose?.();
  assert.equal(t.statuses.at(-1), "切れました。つなぎ直しています…");
  t.terminal.resize({ cols: 80, rows: 30 });
  t.clock.advance(999);
  assert.equal(t.sockets.length, 1);
  t.clock.advance(1);
  assert.equal(t.sockets.length, 2);
  t.shown();
  assert.deepEqual([t.statuses.at(-1), t.last().sent], ["", ['{"type":"resize","cols":80,"rows":30}']]);
});

test("本体とつながっていない間はつなぎに行かず、戻ったら、残っているつながりも捨ててつなぐ", () => {
  const t = setup();
  t.shown();
  t.state.kind = "retrying";
  t.last().onclose?.();
  t.clock.advance(60_000);
  assert.deepEqual([t.sockets.length, t.statuses.at(-1)], [1, ""]);
  t.state.kind = "open";
  t.opens.emit();
  assert.equal(t.sockets.length, 2);
  t.opens.emit();
  assert.deepEqual([t.sockets.length, t.sockets[1].closed], [3, 1]);
});

test("つながる前に断られたら、本体にシェルがあるかを見て、なければやめる。分からなければ続ける", async () => {
  const gone = setup();
  gone.exists(async () => false);
  gone.last().onclose?.();
  await gone.answered();
  gone.clock.advance(60_000);
  assert.deepEqual([gone.sockets.length, gone.statuses.at(-1)], [1, "このシェルは、もう本体にありません"]);

  const unknown = setup();
  unknown.exists(async () => Promise.reject(new Error("Network request failed")));
  unknown.last().onclose?.();
  await unknown.answered();
  unknown.clock.advance(1_000);
  assert.equal(unknown.sockets.length, 2);
});

test("シェルが終わった・画面を閉じたら、つなぎ直さない。つながる前に閉じたものは、つながったときに切る", () => {
  const ended = setup();
  ended.shown();
  ended.say({ type: "exit", exit_code: 0 });
  ended.last().onclose?.();
  ended.clock.advance(60_000);
  assert.deepEqual([ended.sockets.length, ended.statuses.at(-1), ended.got], [1, "シェルが終わりました", ["snapshot", "exit"]]);

  const closed = setup();
  closed.terminal.stop();
  closed.last().onopen?.();
  assert.deepEqual([closed.last().closed, closed.last().sent], [2, []]);
  closed.last().onclose?.();
  closed.opens.emit();
  closed.clock.advance(60_000);
  assert.equal(closed.sockets.length, 1);
});
