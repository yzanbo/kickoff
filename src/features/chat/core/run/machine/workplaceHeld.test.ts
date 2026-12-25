// 実行の状態機械（step）のうち、作業場所の片付け中: どの出来事でも作業を始めず、指示を順番も変えずに留める・印が外れたら留めたものだけを見直す
import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_OUTBOX, newMessage, type Outbox } from "@shared/chat/outbox";
import { newReservation, type MoveReservation, type ReservedRow } from "@shared/chat/reservation";
import { WORKPLACE_HELD_NOTE } from "@shared/foundation/workplaceHold";
import { step } from "./step";
import { initialRunState, noCompaction, waitsToResume } from "./state";
import type { ChatRunState, Effect, Env, RecoveryGate, RunEvent } from "./types";

const NOW = "2026-12-23T00:00:00.000Z";
const env: Env = { now: NOW, newId: () => "id", shuttingDown: false, hasSession: true, hasTurnEndTasks: false, providerHandoff: null, providerHandoffQueued: [], preCompact: null, preCompactSent: false, autoResumeOnReconnect: true, chatFailed: true, trustHold: () => null, workplaceHeld: () => true, noteWait: () => null };

/** 出来事を順に渡す（held: 片付け中か）。最後の状態と、すべての命令 */
function run(s: ChatRunState, events: RunEvent[], held: boolean): { s: ChatRunState; effects: Effect[] } {
  let seq = 0;
  const effects: Effect[] = [];
  for (const event of events) {
    const done = step(s, event, { ...env, newId: () => `n${++seq}`, workplaceHeld: () => held });
    s = done.state;
    effects.push(...done.effects);
  }
  return { s, effects };
}
const msg = (text: string) => ({ text, options: {}, attachments: [], marks: {} });
const row = (text: string, extra: object = {}) => ({ ...newMessage(env, text, {}, []), id: text, ...extra });
const box = (patch: Partial<Outbox>): Outbox => ({ ...EMPTY_OUTBOX, ...patch });
const idle = (patch: Partial<ChatRunState> = {}): ChatRunState => ({ ...initialRunState(), ...patch });
const recovery = (step: RecoveryGate["step"], patch: Partial<RecoveryGate> = {}): ChatRunState["gates"] => ({ ...initialRunState().gates, recovery: { reason: "reconnect", holds: false, step, attempts: 2, agents: {}, workflows: [], ...patch } });
const later = (s: ChatRunState) => s.outbox.later.map((m) => m.text);
const kinds = (effects: Effect[]) => effects.map((e) => (e.do === "reply" ? `reply:${e.result}` : e.do === "start_turn" ? `start:${e.item?.text ?? e.turn}` : e.do === "reject" ? `reject:${e.message}` : e.do));
const refused = `reject:${WORKPLACE_HELD_NOTE}`;

/** 渡す前の状態（送るものがない状態だけだと、守りがなくても作業は始まらない） */
const STATES: Record<string, ChatRunState> = {
  何もない: idle(),
  送信待ちがある: idle({ outbox: box({ later: [row("1"), row("2")] }) }),
  消去の行がある: idle({ outbox: box({ later: [row("", { id: "1", clear: true }), row("2")] }) }),
  圧縮の行がある: idle({ outbox: box({ later: [row("", { id: "1", compact: true }), row("2")] }) }),
  止めた送信待ちがある: idle({ outbox: box({ later: [row("1")], paused: true }) }),
  送信待ちの上に線がある: idle({ outbox: box({ later: [row("1")], stops: [0] }) }),
  送信待ちを書き直している: idle({ outbox: box({ later: [row("1")] }), editing: { now: [], later: ["1"] } }),
  預かりを書き直している: idle({ outbox: box({ now: [row("1")] }), editing: { now: ["1"], later: [] } }),
  通信を待っている: idle({ gates: recovery({ at: "wait", for: { kind: "online" }, then: "resume" }) }),
  時刻を待っている: idle({ gates: recovery({ at: "wait", for: { kind: "clock", at: 0 }, then: "resume" }) }),
  片付けが終わるのを待っている: idle({ gates: recovery({ at: "wait", for: { kind: "workplace" }, then: "resume" }) }),
  再開するか聞いている: idle({ gates: recovery({ at: "asking" }), outbox: box({ later: [row("1")] }) }),
  起動したときの確かめ: idle({ gates: { ...initialRunState().gates, restart: { interrupted: true, queued: true } }, outbox: box({ later: [row("1")] }) }),
  信頼で留めている: idle({ gates: { ...initialRunState().gates, trust: true }, outbox: box({ later: [row("1")] }) }),
  準備の途中: idle({ phase: { kind: "preparing", why: "move_workplace", stopRequested: false }, outbox: box({ now: [row("1")], later: [row("2")] }) }),
  作業の終わりにすることの途中: idle({ phase: { kind: "settling", then: { compact: "auto", send: true }, stopRequested: false }, outbox: box({ later: [row("1")] }) }),
  作業の終わり: idle({ phase: { kind: "turn", id: "t", turn: "message", tell: "closed", compaction: noCompaction(), stopRequested: false, telling: null, compactBy: null }, outbox: box({ now: [row("1")], later: [row("2")] }) }),
};

const reserved = (patch: Partial<MoveReservation> = {}): ReservedRow => ({
  ...row("予約"),
  move: { ...newReservation({ to: { kind: "main", branch: null, base: null, path: null, label: "本体" }, from: "/w", carry: false, new_chat: false, move_only: false }), ...patch },
});
/** 作業場所を移す予約がある状態（始めないことの総当たりだけに使う。待つのをやめたときの止まり方は、ほかの送信待ちと違う = reservation.test.ts） */
const RESERVED: Record<string, ChatRunState> = {
  予約が順番を待っている: idle({ outbox: box({ later: [reserved(), row("1")] }) }),
  予約が止まっている: idle({ outbox: box({ later: [reserved({ wait: "stopped" })] }) }),
  移り終えて頼む文が残っている: idle({ outbox: box({ later: [reserved({ stage: "moved", wait: "unsent" })] }) }),
  予約の用意の途中: idle({ phase: { kind: "preparing", why: "reserved_move", stopRequested: false }, outbox: box({ now: [row("1")], later: [reserved({ stage: "making" }), row("2")] }) }),
  移り終えるところ: idle({ phase: { kind: "preparing", why: "reserved_move", stopRequested: false }, outbox: box({ later: [reserved({ stage: "moved" })] }) }),
};

/** 全部の出来事（出来事を足したら、ここにも足すまで型が合わない） */
const EVENTS: Record<RunEvent["type"], RunEvent[]> = {
  send: (["idle", "now", "later"] as const).flatMap((when): RunEvent[] => [
    { type: "send", when, message: msg("送る") },
    { type: "send", when, message: msg("/clear") },
    { type: "send", when, message: msg("中から"), keepWhenHeld: true },
    { type: "send", when, message: msg("置く"), hold: true },
  ]),
  sending_done: [{ type: "sending_done" }],
  queue_restore_head: [{ type: "queue_restore_head", item: row("戻す") }],
  queue: [
    { type: "queue", commands: [{ op: "set_paused", paused: false }] },
    { type: "queue", commands: [{ op: "set_stops", stops: [] }] },
    { type: "queue", commands: [{ op: "remove", ids: ["1"] }] },
    { type: "queue", commands: [{ op: "edit", id: "1", text: "直した" }] },
  ],
  queue_send: [
    { type: "queue_send", mode: "now", id: "1" },
    { type: "queue_send", mode: "all" },
    { type: "queue_send", mode: "in_order" },
  ],
  editing: [
    { type: "editing", lane: "now", ids: [] },
    { type: "editing", lane: "later", ids: [] },
  ],
  edit_hold_expired: [
    { type: "edit_hold_expired", lane: "now" },
    { type: "edit_hold_expired", lane: "later" },
  ],
  cancel: [{ type: "cancel" }],
  compact: [{ type: "compact" }],
  clear: [{ type: "clear", pump: true }],
  begin: [{ type: "begin", why: "move_workplace" }],
  prepared: [{ type: "prepared" }, { type: "prepared", next: "send_next" }, { type: "prepared", next: "deliver" }],
  turn_started: [{ type: "turn_started", turn: "message", compactBy: null }],
  tell_ready: [{ type: "tell_ready", ready: true }],
  tell_result: [{ type: "tell_result", id: "1", ok: true }],
  pre_compact_told: [{ type: "pre_compact_told", ok: true }],
  compacting: [{ type: "compacting", active: true, at: NOW, trigger: "auto" }],
  compacted: [{ type: "compacted", post: "圧縮後", compactRun: false }],
  pre_compact_injected: [{ type: "pre_compact_injected" }],
  turn_ended: [{ type: "turn_ended", outcome: { status: "completed", network: false } }],
  settled: [{ type: "settled", closing: false }],
  continuation: [{ type: "continuation", text: "続き", afterFinish: true }],
  send_next: [{ type: "send_next" }],
  workplace_released: [{ type: "workplace_released" }],
  drop_waiting: [{ type: "drop_waiting" }],
  online: [{ type: "online" }],
  clock: [{ type: "clock", now: Date.parse(NOW) }],
  limit_found: [{ type: "limit_found", at: NOW }],
  answer_recovery: [{ type: "answer_recovery", allow: true }, { type: "answer_recovery", allow: false }],
  stop_reconnect: [{ type: "stop_reconnect" }],
  forget_recovery: [{ type: "forget_recovery" }],
  recovery_resumed: [{ type: "recovery_resumed" }],
  forget_interrupted: [{ type: "forget_interrupted" }],
  answer_restart: (["send", "continue", "pause"] as const).map((action): RunEvent => ({ type: "answer_restart", action, agents: [], workflows: [] })),
  park_now: [{ type: "park_now" }],
  gates: [{ type: "gates", patch: { restart: null } }],
  set_paused: [{ type: "set_paused", paused: false }],
  reserve: [{ type: "reserve", item: reserved() }],
  reserved_start: [{ type: "reserved_start", id: "予約", confirmed: true }],
  reserved_cancel: [{ type: "reserved_cancel", id: "予約" }],
  reserved_progress: [{ type: "reserved_progress", id: "予約", patch: { stage: "made" } }],
  reserved_locked: [{ type: "reserved_locked" }],
  reserved_moved: [{ type: "reserved_moved", id: "予約" }],
  reserved_ended: [
    { type: "reserved_ended", id: "予約", end: { how: "moved", closing: false } },
    { type: "reserved_ended", id: "予約", end: { how: "failed", error: "作れません", fix: "name", before: { status: "completed", error: null, failure_handling: null } } },
    { type: "reserved_ended", id: "予約", end: { how: "cancelled", error: null } },
    { type: "reserved_ended", id: "予約", end: { how: "stale", notice: "古い依頼です" } },
    { type: "reserved_ended", id: "もうない予約", end: { how: "moved", closing: false } },
  ],
  reserved_cleaned: [{ type: "reserved_cleaned", id: "予約", error: null, back: "stopped", notice: null }],
  reserved_stale: [{ type: "reserved_stale", id: "予約", notice: "古い依頼" }],
  reserved_trust: [{ type: "reserved_trust" }],
  reserved_unsent: [{ type: "reserved_unsent", error: null }],
  reserved_misplaced: [{ type: "reserved_misplaced", error: "場所が違います", fix: "target", before: { status: "completed", error: null, failure_handling: null } }],
  reserved_dropped: [{ type: "reserved_dropped", notice: "古い依頼です" }],
};

const STARTS: readonly Effect["do"][] = ["start_turn", "resume_recovery", "clear_session", "run_reserved"];

test("片付け中は、どの状態でどの出来事が来ても作業を始めない（印がなければ始まる組み合わせがあることも見る）", () => {
  let started = 0;
  for (const [name, state] of Object.entries({ ...STATES, ...RESERVED })) {
    for (const event of Object.values(EVENTS).flat()) {
      const { effects } = run(state, [event], true);
      assert.deepEqual(effects.filter((e) => STARTS.includes(e.do)), [], `${name} に ${JSON.stringify(event)}`);
      if (run(state, [event], false).effects.some((e) => STARTS.includes(e.do))) started += 1;
    }
  }
  assert.ok(started > 30, `印がないときに始まる組み合わせが少なすぎる（${started}）`);
});

test("留めた送信待ち・預かりは、中身も順番も変えず、印が外れたら頭から送る", () => {
  const queued = run(STATES.送信待ちがある, [{ type: "send_next" }], true);
  assert.deepEqual([later(queued.s), queued.s.gates.workplace, kinds(queued.effects)], [["1", "2"], true, []]);
  const freed = run(queued.s, [{ type: "workplace_released" }], false);
  assert.deepEqual([kinds(freed.effects), later(freed.s), freed.s.gates.workplace], [["start:1"], ["2"], false]);
  // 書き直しが終わった預かりは、預かりのまま留める
  const edited = run(STATES.預かりを書き直している, [{ type: "editing", lane: "now", ids: [] }], true);
  assert.deepEqual([edited.s.outbox.now.map((m) => m.text), edited.s.gates.workplace], [["1"], true]);
  assert.deepEqual(kinds(run(edited.s, [{ type: "workplace_released" }], false).effects), ["start:1"]);
  // ほかの印がまだ付いていれば待つ
  assert.deepEqual(run(queued.s, [{ type: "workplace_released" }], true).s, queued.s);
});

test("片付けの前から止まっていた送信待ちは、印が外れても送らない（作業していなくても残した返答・止めた・線がある）", () => {
  const handed = run(idle(), [{ type: "send", when: "later", message: msg("子の返答"), hold: true }], true);
  assert.deepEqual([later(handed.s), handed.s.gates.workplace], [["子の返答"], false]);
  for (const state of [handed.s, STATES.送信待ちがある, STATES.止めた送信待ちがある, STATES.送信待ちの上に線がある]) {
    assert.deepEqual(kinds(run(state, [{ type: "workplace_released" }], false).effects), []);
  }
  // 留めたあとで止めたら、印が外れても送らない
  const paused = run(STATES.送信待ちがある, [{ type: "send_next" }, { type: "queue", commands: [{ op: "set_paused", paused: true }] }], true);
  assert.deepEqual(kinds(run(paused.s, [{ type: "workplace_released" }], false).effects), []);
});

test("断る: 人が送る・すぐ送る・圧縮・消去は 409 で状態を変えない。Kickoff が中から送るものは断らずに留める", () => {
  for (const when of ["idle", "now", "later"] as const) assert.deepEqual(kinds(run(idle(), [{ type: "send", when, message: msg("あ") }], true).effects), [refused]);
  for (const event of [...EVENTS.queue_send, { type: "compact" }, { type: "clear", pump: true }] as RunEvent[]) {
    const done = run(STATES.送信待ちがある, [event], true);
    assert.deepEqual([kinds(done.effects), done.s], [[refused], STATES.送信待ちがある]);
  }
  const inner = run(STATES.送信待ちがある, [{ type: "send", when: "now", message: msg("中から"), keepWhenHeld: true }], true);
  assert.deepEqual([kinds(inner.effects), later(inner.s), inner.s.gates.workplace], [["reply:queued"], ["1", "2", "中から"], true]);
});

test("再開: 通信・時刻の待ちは待ったまま。「再開する」と答えたら片付けのあとに 1 回だけ再開し、回数に数えない。「やめる」はいつもどおり", () => {
  for (const name of ["通信を待っている", "時刻を待っている"]) {
    const event: RunEvent = name === "通信を待っている" ? { type: "online" } : { type: "clock", now: Date.parse(NOW) };
    assert.deepEqual(run(STATES[name], [event], true).s, STATES[name]);
    assert.deepEqual(kinds(run(STATES[name], [event], false).effects), ["resume_recovery"]);
  }
  const answered = run(STATES.再開するか聞いている, [{ type: "answer_recovery", allow: true }], true);
  assert.deepEqual([kinds(answered.effects), answered.s.gates.recovery?.step], [[], { at: "wait", for: { kind: "workplace" }, then: "resume" }]);
  const freed = run(answered.s, [{ type: "workplace_released" }], false);
  assert.deepEqual([kinds(freed.effects), freed.s.gates.recovery?.step.at, freed.s.gates.recovery?.attempts], [["resume_recovery"], "resuming", 0]);
  assert.equal(run(STATES.再開するか聞いている, [{ type: "answer_recovery", allow: false }], true).s.gates.recovery, null);
});

test("片付けがチャットの作業場所を移している間（会話を写す準備）も、人の指示は断る。中から送るものは留め、印が外れたら送る", () => {
  const moving = idle({ phase: { kind: "preparing", why: "move_workplace", stopRequested: false } });
  const events: RunEvent[] = [...(["idle", "now", "later"] as const).map((when): RunEvent => ({ type: "send", when, message: msg("あ") })), ...EVENTS.queue_send, { type: "compact" }, { type: "clear", pump: true }];
  for (const event of events) {
    const done = run(moving, [event], true);
    assert.deepEqual([kinds(done.effects), done.s], [[refused], moving], JSON.stringify(event));
  }
  const inner = run(moving, [{ type: "send", when: "now", message: msg("中から"), keepWhenHeld: true }, { type: "prepared" }], true);
  assert.deepEqual([kinds(inner.effects), later(inner.s)], [["reply:queued"], ["中から"]]);
  assert.deepEqual(kinds(run(inner.s, [{ type: "workplace_released" }], false).effects), ["start:中から"]);
  // 片付けでない移し（利用者が移す）と、AI の作業の終わりの片付けの間は、いままでどおり預かる
  assert.deepEqual(kinds(run(moving, [{ type: "send", when: "now", message: msg("あ") }], false).effects), ["reply:held"]);
  assert.deepEqual(kinds(run(STATES.作業の終わりにすることの途中, [{ type: "send", when: "now", message: msg("あ") }], true).effects), ["reply:held"]);
});

test("起動したときの確かめ: 片付け中は、作業を始める答えを受けずカードを残す。止めておくは受け、印が外れても動かさない", () => {
  for (const action of ["send", "continue"] as const) assert.deepEqual(run(STATES.起動したときの確かめ, [{ type: "answer_restart", action, agents: [], workflows: [] }], true).s, STATES.起動したときの確かめ);
  const paused = run(STATES.起動したときの確かめ, [{ type: "answer_restart", action: "pause", agents: [], workflows: [] }], true);
  assert.deepEqual([paused.s.gates.restart, paused.s.outbox.paused, later(paused.s), kinds(paused.effects)], [null, true, ["1"], ["resume_pending", "acknowledge_failure"]]);
  assert.deepEqual(kinds(run(paused.s, [{ type: "workplace_released" }], false).effects), []);
});

test("待っている再開をやめる: 数えるものは全部やめて数えなくなり、指示は順番のまま止めた送信待ちに残る。作業中なら何もしない", () => {
  const still = ["何もない", "止めた送信待ちがある", "送信待ちの上に線がある", "準備の途中", "作業の終わりにすることの途中", "作業の終わり"];
  const waiting = Object.entries(STATES).filter(([name]) => !still.includes(name));
  for (const [name, state] of Object.entries(STATES)) assert.equal(waitsToResume(state), !still.includes(name), name);
  for (const [name, state] of waiting) {
    const { s, effects } = run(state, [{ type: "drop_waiting" }], false);
    assert.equal(waitsToResume(s), false, name);
    assert.deepEqual(effects.filter((e) => STARTS.includes(e.do)), [], name);
    assert.deepEqual(s.outbox.later.map((m) => m.text), [...state.outbox.now, ...state.outbox.later].map((m) => m.text), name);
    assert.deepEqual([s.gates.recovery, s.gates.restart, s.outbox.paused], [null, null, s.outbox.later.length > 0], name);
    // 印が外れても、つながっても動かない
    assert.deepEqual(kinds(run(s, [{ type: "workplace_released" }, { type: "online" }, { type: "clock", now: Date.parse(NOW) }], false).effects), [], name);
  }
  assert.deepEqual(run(STATES.作業の終わり, [{ type: "drop_waiting" }], false).s, STATES.作業の終わり);
  // 前から止めていた送信待ちに預かりを足しても、まとめて止めるだけ（線を足すと、自動で送るに戻したときに預かりのあとでもう一度止まる）
  const { outbox } = run({ ...initialRunState(), outbox: { ...EMPTY_OUTBOX, now: [row("い")], later: [row("次")], paused: true } }, [{ type: "drop_waiting" }], false).s;
  assert.deepEqual([outbox.later.map((m) => m.text), outbox.paused, outbox.stops], [["い", "次"], true, []]);
  // 聞いていた確かめは取り下げ、起動したときの印も外す
  assert.deepEqual(kinds(run(STATES.再開するか聞いている, [{ type: "drop_waiting" }], false).effects), ["withdraw_ask"]);
  assert.deepEqual(kinds(run(STATES.起動したときの確かめ, [{ type: "drop_waiting" }], false).effects), ["resume_pending"]);
});
