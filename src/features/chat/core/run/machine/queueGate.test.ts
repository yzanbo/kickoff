// 送る直前の照らし合わせの印のある行（止めたら先頭へ戻す・人が消したら知らせる・作業中すぐ送る予約・まとめる拒否・新しく送った指示）の状態機械テスト
import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_OUTBOX, newMessage } from "@shared/chat/outbox";
import { initialRunState, noCompaction } from "./state";
import { step } from "./step";
import type { ChatRunState, Effect, Env, RunEvent } from "./types";

const gate = { kind: "test_gate", label: "タスク 0001 の依頼", payload: { project_id: 1, task_number: 1 } };
const env: Env = {
  now: "2026-12-01T00:00:00.000Z",
  newId: () => "n1",
  shuttingDown: false,
  hasSession: true,
  hasTurnEndTasks: false,
  providerHandoff: null,
  providerHandoffQueued: [],
  preCompact: null,
  preCompactSent: false,
  autoResumeOnReconnect: true,
  chatFailed: false,
  trustHold: () => null, workplaceHeld: () => false,
  noteWait: () => null,
};

function run(s: ChatRunState, events: RunEvent[]): { s: ChatRunState; effects: Effect[] } {
  const effects: Effect[] = [];
  for (const e of events) {
    const res = step(s, e, env);
    s = res.state;
    effects.push(...res.effects);
  }
  return { s, effects };
}

const row = (id: string, gated = false) => ({
  ...newMessage(env, id, { model: "sonnet" }, [], {}, gated ? gate : undefined),
  id,
});

const busyTurn = (later: ChatRunState["outbox"]["later"], paused = false): ChatRunState => ({
  ...initialRunState(),
  phase: { kind: "turn", id: "t1", turn: "message", tell: "open", compaction: noCompaction(), stopRequested: false, telling: null, compactBy: null },
  outbox: { ...EMPTY_OUTBOX, later, paused },
});

test("止めるよう頼まれた印のある行は、保留にせずに先頭へ戻す（線の位置も合わせ、次に送るときにもう一度照らし合わせる）", () => {
  const g1 = row("g1", true);
  const m2 = row("m2");
  const back = run({ ...initialRunState(), phase: { kind: "preparing", why: "send", stopRequested: true }, outbox: { ...EMPTY_OUTBOX, later: [m2], stops: [0] } }, [
    { type: "queue_restore_head", item: g1 },
  ]);
  assert.equal(back.s.phase.kind, "idle");
  assert.deepEqual(back.s.outbox.later.map((m) => m.id), ["g1", "m2"]);
  assert.deepEqual(back.s.outbox.stops, [1]);
  // 保留はないので、送信待ちの次を頼めば先頭の印のある行から送る（送る直前にまた照らし合わせる）
  const next = run({ ...back.s, outbox: { ...back.s.outbox, stops: [] } }, [{ type: "send_next" }]);
  assert.equal(next.effects.some((e) => e.do === "start_turn" && e.item?.id === "g1" && e.from === "queue" && e.fresh === undefined), true);
});

test("人が送信待ちから消した印のある行は queue_removed で知らせる（印のない行・消していない行は知らせない）", () => {
  const g1 = row("g1", true);
  const g2 = row("g2", true);
  const m1 = row("m1");
  const busy = busyTurn([g1, m1, g2]);
  const removed = run(busy, [{ type: "queue", commands: [{ op: "remove", ids: ["g1", "m1"] }] }]);
  assert.deepEqual(removed.effects, [{ do: "queue_removed", items: [g1] }]);
  assert.deepEqual(removed.s.outbox.later.map((m) => m.id), ["g2"]);
  assert.deepEqual(run(busy, [{ type: "queue", commands: [{ op: "remove", ids: ["m1"] }] }]).effects, []);
  // 全部消すと、残っていた印のある行をまとめて知らせる
  assert.deepEqual(run(busy, [{ type: "queue", commands: [{ op: "clear" }] }]).effects, [{ do: "queue_removed", items: [g1, g2] }]);
  // 断られた命令（見つからない）は何も知らせない
  assert.deepEqual(run(busy, [{ type: "queue", commands: [{ op: "remove", ids: ["x"] }] }]).effects, [{ do: "reject", status: 404, message: "待ちの指示が見つかりません" }]);
});

test("作業していないときに先頭の印のある行を消すと、線で止まっていなければ後ろの行を送る", () => {
  const g1 = row("g1", true);
  const m2 = row("m2");
  const idle = { ...initialRunState(), outbox: { ...EMPTY_OUTBOX, later: [g1, m2], stops: [0] } };
  // 1 件目の上の線は残るので、後ろの m2 は線で待つ
  const withStop = run(idle, [{ type: "queue", commands: [{ op: "remove", ids: ["g1"] }] }]);
  assert.deepEqual(withStop.effects, [{ do: "queue_removed", items: [g1] }]);
  assert.deepEqual(withStop.s.outbox.stops, [0]);
  // 線を消すと送る
  const opened = run(withStop.s, [{ type: "queue", commands: [{ op: "set_stops", stops: [] }] }]);
  assert.equal(opened.effects.some((e) => e.do === "start_turn" && e.item?.id === "m2" && e.from === "queue"), true);
});

test("作業していないときの印のある行の［すぐ送る］は、送信待ちから出した行として start_turn に進む（fresh は付けない）", () => {
  const g1 = row("g1", true);
  const m2 = row("m2");
  const sent = run({ ...initialRunState(), outbox: { ...EMPTY_OUTBOX, later: [m2, g1], paused: true } }, [{ type: "queue_send", mode: "now", id: "g1" }]);
  const start = sent.effects.find((e) => e.do === "start_turn");
  assert.ok(start?.do === "start_turn" && start.item?.id === "g1");
  assert.equal(start.from, "user");
  assert.equal(start.fresh, undefined);
  assert.deepEqual(sent.s.outbox.later.map((m) => m.id), ["m2"]);
});

test("作業中のゲート付き行［すぐ送る］: tell せず先頭へ予約し、paused 中なら元先頭の前に線を立てて作業後に送る", () => {
  const m1 = row("m1");
  const g1 = row("g1", true);
  const busy = busyTurn([m1, g1], true);

  const reserved = run(busy, [{ type: "queue_send", mode: "now", id: "g1" }]);
  assert.deepEqual(reserved.effects, [{ do: "reply", result: "queued", id: "g1" }]);
  assert.equal(reserved.s.outbox.now.length, 0);
  assert.equal(reserved.s.outbox.paused, false);
  assert.deepEqual(reserved.s.outbox.later.map((m) => m.id), ["g1", "m1"]);
  assert.deepEqual(reserved.s.outbox.stops, [1]);

  // 作業終了時は線 1 より上の g1 だけが先頭オプションごと送られ、残った m1 の前（stops=[0]）で止まる
  const ended = run(reserved.s, [{ type: "turn_ended", outcome: { status: "completed", network: false } }]);
  const start = ended.effects.find((e) => e.do === "start_turn");
  assert.ok(start?.do === "start_turn");
  assert.equal(start.item?.id, "g1");
  assert.deepEqual(start.item?.options, { model: "sonnet" });
  assert.deepEqual(ended.s.outbox.later.map((m) => m.id), ["m1"]);
  assert.deepEqual(ended.s.outbox.stops, [0]);
});

test("作業中の queue_send(mode: all) 全体と queueBehindExisting の積み上げルール", () => {
  const m1 = row("m1");
  const m2 = row("m2");
  const g1 = row("g1", true);
  const busy = busyTurn([m1, g1, m2]);

  // ゲート行を含む全件まとめは 409 で拒否
  const allRejected = run(busy, [{ type: "queue_send", mode: "all" }]);
  assert.equal(allRejected.effects[0]?.do, "reject");

  // 選択まとめは通常指示だけ結合して送り、ゲート行は列に残す
  const partial = run(busy, [{ type: "queue_send", mode: "all", ids: ["m1", "g1", "m2"] }]);
  assert.equal(partial.effects.some((e) => e.do === "tell" && e.item.text === "m1\n\nm2"), true);
  assert.deepEqual(partial.s.outbox.later.map((m) => m.id), ["g1"]);

  // 空きチャットでも queueBehindExisting: true かつ paused 等で待ち行列があれば末尾へ積む
  const pausedIdle = { ...initialRunState(), outbox: { ...EMPTY_OUTBOX, later: [m1], paused: true } };
  const queued = run(pausedIdle, [{ type: "send", when: "later", queueBehindExisting: true, message: { text: "r", options: {}, attachments: [], marks: {}, gate } }]);
  assert.deepEqual(queued.effects, [{ do: "reply", result: "queued", id: "n1" }]);
  assert.deepEqual(queued.s.outbox.later.map((m) => m.id), ["m1", "n1"]);
});

test("新しく送った指示: 空いているチャットへすぐ送る照合つきの指示は start_turn に fresh を付ける（照合で止まったら送信待ちに残さない）", () => {
  const sent = run(initialRunState(), [{ type: "send", when: "later", message: { text: "レビュー", options: {}, attachments: [], marks: {}, gate }, queueBehindExisting: true }]);
  const start = sent.effects.find((e) => e.do === "start_turn");
  assert.ok(start?.do === "start_turn");
  assert.equal(start.from, "user");
  assert.equal(start.fresh, true);
  assert.deepEqual(sent.s.outbox.later, []);

  // 送信待ちから送る行（pumpLater）には付けない
  const queued = run({ ...initialRunState(), outbox: { ...EMPTY_OUTBOX, later: [row("g2", true)] } }, [{ type: "send_next" }]);
  const pumped = queued.effects.find((e) => e.do === "start_turn");
  assert.ok(pumped?.do === "start_turn" && pumped.from === "queue");
  assert.equal(pumped.fresh, undefined);
});
