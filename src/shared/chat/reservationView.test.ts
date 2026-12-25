import assert from "node:assert/strict";
import { test } from "vitest";
import { newReservation, newWorktreeLabel, type MoveReservation, type ReservedRow } from "./reservation";
import { overtakeNote, reservationProceeds, reservationViewOf, movingSendWait, type ReservationContext } from "./reservationView";
import { makeQueuedMessage } from "./testing";

const LABEL = newWorktreeLabel("feat/x", null);
const row = (patch: Partial<MoveReservation> = {}): ReservedRow => ({
  ...makeQueuedMessage("実装して"),
  move: { ...newReservation({ to: { kind: "new", branch: "feat/x", base: null, path: "/wt", label: LABEL }, from: null, carry: false, new_chat: false, move_only: false }), ...patch },
});
const view = (patch: Partial<MoveReservation>, context: Partial<ReservationContext> = {}) => reservationViewOf(row(patch), { queue: { waiting: null, handoff_held: false }, ahead: 0, working: false, ...context });

test("用意している間は、作っている・用意している・移っているを書き分け、やめるだけを出す", () => {
  const making = view({ stage: "making" }, { queue: { waiting: "busy", handoff_held: false } });
  assert.deepEqual([making.text, making.working, making.start, making.cancel], [`${LABEL}を作っています…`, true, null, "やめる"]);
  assert.equal(view({ stage: "making", to: { kind: "new", branch: "feat/x", base: { kind: "checkout" }, path: "/wt", label: "ワークツリー（feat/x）" } }).text, "ワークツリー（feat/x）を用意しています…");
  assert.equal(view({ stage: "making", to: { kind: "main", branch: null, base: null, path: null, label: "本体" } }).text, "本体へ移っています…");
  assert.equal(view({ stage: "made" }).text, `${LABEL}へ移っています…`);
  const cancelling = view({ stage: "making", wait: "cancelling" });
  assert.deepEqual([cancelling.text, cancelling.cancel], ["取りやめています…", null]);
});

test("順番を待つ間は、何が済んだら移るかを書く", () => {
  assert.equal(view({}, { working: true, queue: { waiting: "busy", handoff_held: false } }).text, `作業が終わったら、${LABEL}へ移ります`);
  assert.equal(view({}, { working: true, queue: { waiting: "busy", handoff_held: false }, ahead: 2 }).text, `前の 2 件が済んだら、${LABEL}へ移ります`);
  const paused = view({}, { queue: { waiting: "paused", handoff_held: false }, ahead: 1 });
  assert.match(paused.text, /^送信待ちが止まっています/);
  assert.equal(paused.start?.label, "移って始める");
  assert.equal(view({}, { queue: { waiting: "handoff", handoff_held: true } }).start, null);
});

test("作業していないのに待つ理由がなければ、止まっていると書いて進めるボタンを出す（自動では進まない）", () => {
  const idle = view({}, { ahead: 1 });
  assert.deepEqual([idle.text, idle.start?.label], [`${LABEL}へ移る予約が止まっています`, "移って始める"]);
  const proceeds = (patch: Partial<MoveReservation>, waiting: "busy" | "trust" | null) => {
    const held = row(patch);
    return reservationProceeds(held, { messages: [held], paused: false, stops: [], waiting });
  };
  assert.deepEqual([proceeds({}, null), proceeds({}, "busy"), proceeds({ stage: "making" }, null), proceeds({ stage: "moved" }, null), proceeds({ stage: "moved" }, "trust"), proceeds({ stage: "moved" }, "busy")], [false, true, true, false, false, true]);
});

test("待つ理由ごとに、進めるボタンの名前を変える（作りかけがあれば、起動し直したあともやり直す）", () => {
  const labels = (patch: Partial<MoveReservation>) => [view(patch).start?.label, view(patch).cancel];
  assert.deepEqual(labels({ wait: "stopped" }), ["移って始める", "やめる"]);
  assert.deepEqual(labels({ wait: "stopped", move_only: true }), ["いま移る", "やめる"]);
  assert.deepEqual(labels({ wait: "failed", error: "だめ" }), ["やり直す", "やめる"]);
  assert.deepEqual(labels({ wait: "restarted" }), ["移って始める", "やめる"]);
  assert.deepEqual(labels({ wait: "restarted", stage: "making" }), ["やり直す", "やめる"]);
  assert.deepEqual(labels({ wait: "unsent", stage: "moved" }), ["送る", "送らずに外す"]);
  assert.equal(view({ wait: "failed", error: "だめ" }).error, "だめ");
});

test("作りかけを片付けられなかったときだけ、片付けずに外すボタンを足す（取りやめている間は出さない）", () => {
  for (const wait of ["stopped", "failed", "restarted"] as const) {
    const stuck = view({ wait, stage: "making", cleanup_failed: true, error: "調べられません" });
    assert.deepEqual([stuck.start?.label, stuck.cancel, stuck.leave, stuck.error], ["やり直す", "やめる", "片付けずに外す", "調べられません"]);
    assert.equal(view({ wait, stage: "making" }).leave, null);
  }
  assert.equal(view({ wait: "cancelling", cleanup_failed: true }).leave, null);
});

test("前の作業が止まって待つ予約は、別の指示が終われば自動で移るなら、そう書いて進めるボタンを出さない", () => {
  const queue = { waiting: "busy", handoff_held: false, reserved_follows: true } as const;
  const follows = view({ wait: "stopped" }, { working: true, queue });
  assert.deepEqual([follows.text, follows.start, follows.cancel], [`作業が終わったら、${LABEL}へ移ります`, null, "やめる"]);
  assert.equal(view({ wait: "stopped" }, { working: true, queue, ahead: 1 }).text, `前の 1 件が済んだら、${LABEL}へ移ります`);
});

test("別の指示が作業中の間は、進めるボタンを押せない", () => {
  assert.equal(view({ wait: "stopped" }, { working: true }).start?.blocked, true);
  assert.equal(view({ wait: "stopped" }).start?.blocked, false);
});

test("移り終えて信頼の答えを待つ間は、送らずに外すだけを出す", () => {
  const trust = view({ stage: "moved" }, { queue: { waiting: "trust", handoff_held: false } });
  assert.match(trust.text, /信頼の確認に答えると送ります/);
  assert.deepEqual([trust.start, trust.cancel], [null, "送らずに外す"]);
});

test("移り終えた予約: 送るきっかけがなくなっていれば［送る］を出し、ノートの準備などを待っていれば理由を出す", () => {
  const idle = view({ stage: "moved" });
  assert.deepEqual([idle.text, idle.start?.label, idle.cancel], [`${LABEL}へ移りましたが、まだ送っていません`, "送る", "送らずに外す"]);
  const note = view({ stage: "moved" }, { queue: { waiting: "note", handoff_held: false } });
  assert.deepEqual([note.text, note.start], [`${LABEL}へ移りました。ノートの準備が終わるまで待っています`, null]);
  assert.equal(view({ stage: "moved" }, { working: true, queue: { waiting: "busy", handoff_held: false } }).start, null);
});

test("ノートの準備・作業場所の片付けを待つ間は、押しても進まないので、進めるボタンを出さない", () => {
  for (const waiting of ["note", "workplace"] as const) {
    const held = view({}, { ahead: 1, queue: { waiting, handoff_held: false } });
    assert.deepEqual([held.start, held.cancel], [null, "やめる"]);
    assert.match(held.text, /終わるまで待っています/);
  }
});

test("AI の引き継ぎの用意ができるまでは、どの理由で待っていても進めるボタンを出さない。用意ができていれば、前に圧縮・消去があっても出す", () => {
  const held = { waiting: "reservation", handoff_held: true } as const;
  for (const patch of [{ wait: "stopped" }, { wait: "failed" }, { wait: "restarted" }, { wait: "unsent", stage: "moved" }] as const) {
    const stuck = view(patch, { queue: held });
    assert.deepEqual([stuck.start, stuck.cancel !== null], [null, true]);
    assert.match(stuck.text, /AI の引き継ぎを確かめると、進められます$/);
  }
  assert.equal(view({}, { queue: { waiting: "paused", handoff_held: true } }).start, null);
  assert.deepEqual([view({}, { ahead: 1, queue: { waiting: "handoff", handoff_held: false } }).start?.label], ["移って始める"]);
});

test("作業場所の片付け中は、どの理由で待っていても進めるボタンを出さず、終わると進められると書く", () => {
  for (const patch of [{ wait: "stopped" }, { wait: "failed" }, { wait: "restarted" }] as const) {
    const cleaning = view(patch, { queue: { waiting: "reservation", handoff_held: false, workplace_held: true } });
    assert.deepEqual([cleaning.start, cleaning.cancel], [null, "やめる"]);
    assert.match(cleaning.text, /作業場所の片付けが終わると、進められます$/);
  }
  assert.doesNotMatch(view({}, { queue: { waiting: "workplace", handoff_held: false, workplace_held: true } }).text, /進められます/);
});

test("送信待ちを止めているのが再開した作業の間だけなら、終われば進む", () => {
  const held = row();
  const queue = { messages: [held], paused: true, stops: [], waiting: "busy" as const };
  assert.deepEqual([reservationProceeds(held, queue), reservationProceeds(held, { ...queue, paused_until_end: true })], [false, true]);
});

test("前に指示があるときだけ、追い越すことを確かめる", () => {
  assert.deepEqual([overtakeNote(0), overtakeNote(2)], [null, "前の 2 件は、移った先で動きます"]);
});

test("新しいチャットの初めの作業場所を用意している間だけ、入力欄の案内を替える。人の答えを待っていれば、自動では送られないと分かるようにする", () => {
  const wait = (patch: Partial<MoveReservation>, paused = false) => movingSendWait({ messages: [row(patch)], paused });
  assert.deepEqual(wait({ new_chat: true, stage: "making" }), { text: "作業場所の用意が終わったら", blocked: false });
  assert.equal(wait({ new_chat: true, wait: "failed" })?.blocked, true);
  assert.equal(wait({ new_chat: true }, true)?.blocked, true);
  // いまあるチャットは、用意に入ってから（順番を待つ間は、いま送れる）
  assert.equal(wait({ stage: "making" })?.blocked, false);
  // 起動し直した・片付けられなかった作りかけは動いていないので、いまの場所ですぐ送れる
  assert.deepEqual([wait({ stage: "making", wait: "restarted" }), wait({ stage: "made", wait: "failed" })], [null, null]);
  // 線・起動したときの確かめが残っていれば、用意が終わっても後ろの指示は送られない
  const making = [row({ new_chat: true, stage: "making" })];
  const blocked = (held: Parameters<typeof movingSendWait>[0]) => movingSendWait(held)?.blocked;
  assert.deepEqual([blocked({ messages: making, stops: [1] }), blocked({ messages: making, restart_held: true })], [true, true]);
  assert.deepEqual([wait({}), wait({ new_chat: true, stage: "moved" }), movingSendWait({ messages: [], paused: false })], [null, null, null]);
});

test("作業が終わっても動かない予約は、移りますと言わずに止まっている理由を書き、進めるボタンを（作業中なので押せない形で）出す", () => {
  const busy = { waiting: "busy", handoff_held: false } as const;
  const at = (queue: Partial<ReservationContext["queue"]>, ahead = 0) => {
    const { text, start } = view({}, { working: true, ahead, queue: { ...busy, ...queue } });
    return [text, start?.blocked];
  };
  const paused = [`送信待ちを止めてあるので、作業が終わっても移りません（${LABEL}へ移る予約）`, true];
  assert.deepEqual([at({ paused: true }), at({ stops: [0] }), at({ stops: [1] }, 1)], [paused, paused, paused]);
  assert.deepEqual(at({ restart_held: true }), [`起動したときの確かめに答えるまで、作業が終わっても移りません（${LABEL}へ移る予約）`, true]);
  // 再開した作業の間だけ止めている・線が予約より後ろなら、終われば移る
  const follows = [`作業が終わったら、${LABEL}へ移ります`, undefined];
  assert.deepEqual([at({ paused: true, paused_until_end: true }), at({ stops: [1] })], [follows, follows]);
});

test("起動したときの確かめに答えるまでは、作業中でも予約は進まない（移り終えた予約は、確かめを見ずに送る）", () => {
  const proceeds = (patch: Partial<MoveReservation>) => {
    const held = row(patch);
    return reservationProceeds(held, { messages: [held], paused: false, stops: [], waiting: "busy", restart_held: true });
  };
  assert.deepEqual([proceeds({}), proceeds({ stage: "making" }), proceeds({ stage: "moved" })], [false, true, true]);
});

test("［移って始める］を押して準備を待つ予約は、止めてあっても、作業や準備が終われば進む。先頭でなければ、前の指示と一緒に止まっている", () => {
  const pressed = row({ start_pressed: true });
  const queue = { messages: [pressed], paused: true, stops: [], waiting: "busy" as const };
  assert.deepEqual([reservationProceeds(pressed, queue), reservationProceeds(pressed, { ...queue, messages: [makeQueuedMessage("前"), pressed] })], [true, false]);
  assert.equal(view({ start_pressed: true }, { working: true, queue: { waiting: "busy", handoff_held: false, paused: true } }).text, `作業が終わったら、${LABEL}へ移ります`);
});

test("予約の手前の線は、予約の位置までを見る（後ろの線では止まらない）", () => {
  const held = row();
  const proceeds = (stops: number[]) => reservationProceeds(held, { messages: [makeQueuedMessage("前"), held], paused: false, stops, waiting: "busy" });
  assert.deepEqual([proceeds([1]), proceeds([2])], [false, true]);
});
