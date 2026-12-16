// 送信直前ゲート（gateHold・先頭保留・作業中すぐ送る予約・まとめる拒否・後続飛び越し禁止・先頭削除再開）の状態機械テスト
import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_OUTBOX, newMessage } from "@shared/chat/outbox";
import { initialRunState, noCompaction } from "./state";
import { step } from "./step";
import type { ChatRunState, Effect, Env, RunEvent } from "./types";

const gate = { kind: "task_review", label: "タスク 0001 レビュー", payload: { project_id: 1, task_number: 1 } };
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
  trustHold: () => null,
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

test("先頭保留（gateHold）: 先頭に差し戻して自動送信を止め、後続飛び越しの［すぐ送る］［まとめて送る］を 409 で止め、保留行削除で次行を再開する", () => {
  const g1 = row("g1", true);
  const m2 = row("m2");
  const held = run(
    { ...initialRunState(), phase: { kind: "preparing", why: "send", stopRequested: false }, outbox: { ...EMPTY_OUTBOX, later: [m2], stops: [0] } },
    [{ type: "queue_restore_head", item: g1, hold: { item_id: "g1", kind: "task_review", reason: "作業場所が異なります" } }],
  );
  assert.equal(held.s.phase.kind, "idle");
  assert.deepEqual(held.s.outbox.later.map((m) => m.id), ["g1", "m2"]);
  assert.deepEqual(held.s.outbox.stops, [1]);
  assert.deepEqual(held.s.gates.gateHold, { item_id: "g1", kind: "task_review", reason: "作業場所が異なります" });

  // pumpLater（send_next）は何も送らない
  assert.deepEqual(run(held.s, [{ type: "send_next" }]).effects, []);

  // 後続行の［すぐ送る］・選択なしの［まとめて 1 件で送る］・［まとめて送る］はいずれも 409 で止める
  assert.deepEqual(run(held.s, [{ type: "queue_send", mode: "now", id: "m2" }]).effects, [{ do: "reject", status: 409, message: "作業場所が異なります" }]);
  assert.deepEqual(run(held.s, [{ type: "queue_send", mode: "all" }]).effects, [{ do: "reject", status: 409, message: "作業場所が異なります" }]);
  assert.deepEqual(run(held.s, [{ type: "queue_send", mode: "all", ids: ["m2"] }]).effects, [{ do: "reject", status: 409, message: "作業場所が異なります" }]);

  // 保留行自身の［すぐ送る］は再試行として start_turn に進む（送信待ちから出した行なので fresh は付けない。照合で止まれば保留で戻す）
  const retried = run(held.s, [{ type: "queue_send", mode: "now", id: "g1" }]);
  const retriedStart = retried.effects.find((e) => e.do === "start_turn");
  assert.ok(retriedStart?.do === "start_turn" && retriedStart.item?.id === "g1");
  assert.equal(retriedStart.fresh, undefined);

  // 元の列にあった線（stops: [0]）は g1 を先頭に戻したとき [1] になるため、g1 を消すと線は [0] に戻り、後ろの m2 は線で自動送信を待つ
  const removedWithStop = run(held.s, [{ type: "queue", commands: [{ op: "remove", ids: ["g1"] }] }]);
  assert.equal(removedWithStop.s.gates.gateHold, null);
  assert.deepEqual(removedWithStop.s.outbox.stops, [0]);
  assert.deepEqual(removedWithStop.effects, []);

  // 線がない状態で保留されていた行を削除した場合は、直ちに後続 m2 が自動再開する
  const heldNoStop = { ...held.s, outbox: { ...held.s.outbox, stops: [] } };
  const removed = run(heldNoStop, [{ type: "queue", commands: [{ op: "remove", ids: ["g1"] }] }]);
  assert.equal(removed.s.gates.gateHold, null);
  assert.equal(removed.effects.some((e) => e.do === "start_turn" && e.item?.id === "m2" && e.from === "queue"), true);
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
