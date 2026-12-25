// ロックに使う事実のうち、送信待ちにあるいまの依頼の見方（runner は偽物。ロックの決まりは lockModel.test.ts、ルートでの動きは routes.locks.test.ts）
import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_QUEUE_STATE, type QueueState } from "@shared/chat/chatLive";
import { newReservation, reservedRowOf, type MoveReservation } from "@shared/chat/reservation";
import { makeChat, makeQueuedMessage } from "@shared/chat/testing";
import type { QueuedMessage } from "@shared/chat/types";
import { createTaskLocks, type TaskLockDeps } from "./locks";
import { taskRequestMeta } from "./requestMark";
import { makeTaskRow } from "./testing";

const PLACE = { to: { kind: "main", branch: null, base: null, path: null, label: "本体" }, from: null, carry: false, new_chat: false, move_only: false } as const;
const TASK = makeTaskRow(1, { worker_chat_id: 9, request_number: 3 });

test("頼み直す前の依頼を一度も送っていないか: 送信待ちになければ送っていない。残っていれば送るが、取りやめている途中の予約はもう送らない。頼み直したときに待っていなければ、送ってある", () => {
  const gate = taskRequestMeta({ project_id: 1, task_id: 1, task_number: 1, request_number: 3, state: "implementing", records_workplace: false, reserved: null });
  const neverSent = (rows: Partial<MoveReservation>[], waited = true) => {
    const messages = rows.map((move) => ({ id: "r1", text: "続けて", gate, move: { ...newReservation(PLACE), ...move } }) as unknown as QueuedMessage);
    const runner = { isBusy: () => true, queueState: () => ({ ...EMPTY_QUEUE_STATE, messages }) } as unknown as TaskLockDeps["runner"];
    return createTaskLocks({ chats: {} as never, runner, approvals: {} as never }).neverSent(TASK, waited);
  };
  assert.deepEqual([neverSent([]), neverSent([{ wait: "stopped" }]), neverSent([{ wait: "cancelling" }]), neverSent([], false)], [true, false, true, false]);
});

/** 作業を頼まれたチャットの送信待ちだけを偽物で置き、ロックと止まり方を読む */
function look(queue: Partial<QueueState>, busy = true) {
  const state: QueueState = { ...EMPTY_QUEUE_STATE, ...queue };
  const runner = {
    isBusy: () => busy,
    queueState: () => state,
    waitsToResume: () => false,
    idleWaitOf: () => (busy ? null : { resume: null, queue: state }),
    reservationOf: () => reservedRowOf(state.messages),
  } as unknown as TaskLockDeps["runner"];
  const chats = { get: () => makeChat(9, { title: "実装" }), descendants: () => [] } as unknown as TaskLockDeps["chats"];
  const locks = createTaskLocks({ chats, runner, approvals: { list: () => [] } });
  return { lock: locks.lockOf(TASK), stall: locks.stallOf(TASK) };
}
const GATE = taskRequestMeta({ project_id: 1, task_id: 1, task_number: 1, request_number: 3, state: "implementing", records_workplace: false, reserved: null });
const request = makeQueuedMessage("続けて", { gate: GATE });
const reserved = (move: Partial<MoveReservation> = {}): QueuedMessage => ({ ...request, move: { ...newReservation(PLACE), ...move } });
const CHAT = { id: 9, name: "実装" };

test("起動したときの確かめに答えるまでは、作業が終わっても、送信待ちの依頼も予約も自動では始まらない", () => {
  assert.equal(look({ messages: [request], waiting: "busy", restart_held: true }).lock?.stuck, "hold");
  assert.equal(look({ messages: [request], waiting: "busy" }).lock?.stuck, undefined);
  const held = look({ messages: [reserved()], waiting: "busy", restart_held: true });
  assert.deepEqual([held.lock, held.stall?.kind], [null, "reservation"]);
  assert.match(held.stall?.kind === "reservation" ? held.stall.text : "", /答えるまで、作業が終わっても移りません/);
});

test("作業を止めたあとに次が送られるか: 送信待ちを止めている・線・起動したときの確かめでは送られない。移り終えた予約は、どれがあっても送られる", () => {
  const other = makeQueuedMessage("別の指示");
  const next = (queue: Partial<QueueState>) => look({ waiting: "busy", ...queue }).lock?.has_queue;
  assert.deepEqual(
    [next({ messages: [other] }), next({ messages: [other], paused: true }), next({ messages: [other], stops: [0] }), next({ messages: [other], stops: [1] }), next({ messages: [other], restart_held: true }), next({})],
    [true, false, false, true, false, false],
  );
  // 再開した作業の間だけの止め方も、途中で止めれば残る
  assert.equal(next({ messages: [other], paused: true, paused_until_end: true }), false);
  assert.deepEqual([next({ messages: [reserved({ stage: "moved" })], paused: true, stops: [0] }), next({ messages: [reserved()] })], [true, false]);
  // 移ったが送れなかった予約は、人の答えを待つ
  const unsent: QueuedMessage = { ...other, move: { ...newReservation(PLACE), stage: "moved", wait: "unsent" } };
  assert.equal(next({ messages: [unsent, request] }), false);
});

test("ノートの準備・作業場所の片付けを待つ予約は、終わると自動で始まるので、順番待ちと出してロックはしない", () => {
  for (const waiting of ["note", "workplace"] as const) {
    for (const stage of ["waiting", "moved"] as const) assert.deepEqual(look({ messages: [reserved({ stage })], waiting }, false), { lock: null, stall: { kind: "queue", chat: CHAT, reason: waiting } });
    // 前に並んだ指示が準備を待っていても、線の手前なら続けて始まる。予約の手前に線があれば、準備が済んでも始まらない
    const behind = (stops: number[]) => look({ messages: [makeQueuedMessage("前"), reserved()], waiting, stops }, false).stall?.kind;
    assert.deepEqual([behind([]), behind([1])], ["queue", "reservation"]);
  }
  // 人の答えを待つ予約は、これまでどおり予約として出す
  assert.equal(look({ messages: [reserved({ wait: "stopped" })], waiting: "reservation" }, false).stall?.kind, "reservation");
  assert.equal(look({ messages: [reserved({ stage: "moved" })], waiting: "trust" }, false).stall?.kind, "reservation");
});

test("ほかの予約の後ろに並んだ依頼: 前の予約が人の答えを待っていれば始まらないと出す。いまの作業が終われば動く予約・順番を待つ予約の後ろなら、自動で始まる", () => {
  const front = (move: Partial<MoveReservation>): QueuedMessage => ({ ...makeQueuedMessage("移る"), move: { ...newReservation(PLACE), ...move } });
  const stuck = (move: Partial<MoveReservation>, queue: Partial<QueueState> = {}) => look({ messages: [front(move), request], waiting: "busy", ...queue }).lock?.stuck;
  assert.deepEqual([stuck({ wait: "stopped" }), stuck({ wait: "stopped" }, { reserved_follows: true }), stuck({}), stuck({}, { stops: [1] })], ["reservation", undefined, undefined, "paused"]);
});

test("予約の用意をしているだけのチャットは、予約と関係のないタスクでは作業中に数えない。用意に失敗して待つ間に別の作業をしていれば数える", () => {
  const other = (move: Partial<MoveReservation>): QueuedMessage => ({ ...makeQueuedMessage("移る"), move: { ...newReservation(PLACE), ...move } });
  const kind = (move: Partial<MoveReservation>) => look({ messages: [other(move)], waiting: "busy" }).lock?.kind;
  assert.deepEqual([kind({ stage: "making" }), kind({ stage: "moved" }), kind({ stage: "making", wait: "failed" }), kind({})], [undefined, undefined, "busy", "busy"]);
});

test("［移って始める］を押して準備を待つ予約は、送信待ちを止めてあっても順番待ちと出す", () => {
  const pressed = reserved({ start_pressed: true });
  assert.deepEqual(look({ messages: [pressed], waiting: "note", paused: true }, false), { lock: null, stall: { kind: "queue", chat: CHAT, reason: "note" } });
  assert.equal(look({ messages: [pressed], waiting: "busy", paused: true }).stall, null);
  // 前の作業が止まって待つ予約も、準備を待つ前の指示が送られて終われば動くなら、順番待ち。動かないなら、人の答えを待つと出す
  const behind = (queue: Partial<QueueState>) => look({ messages: [makeQueuedMessage("前"), reserved({ wait: "stopped" })], waiting: "note", ...queue }, false).stall?.kind;
  assert.deepEqual([behind({ reserved_follows: true }), behind({})], ["queue", "reservation"]);
});
