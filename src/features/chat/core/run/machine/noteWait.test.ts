// 実行の状態機械（step）のうち、ノートの準備を待つ: 人が送った指示と送信待ちから出すものを留める・すぐ送るは待たない・先に断るもの・印を外す所
import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_OUTBOX, newMessage } from "@shared/chat/outbox";
import { newReservation, reservedRowOf, restoreRow, type MoveReservation } from "@shared/chat/reservation";
import { step } from "./step";
import { initialRunState, noCompaction } from "./state";
import type { ChatRunState, Effect, Env, RecoveryGate, RunEvent, TurnPhase } from "./types";

const env: Env = { now: "2026-12-11T00:00:00.000Z", newId: () => "id", shuttingDown: false, hasSession: true, hasTurnEndTasks: false, providerHandoff: null, providerHandoffQueued: [], preCompact: null, preCompactSent: false, autoResumeOnReconnect: true, chatFailed: false, trustHold: () => null, workplaceHeld: () => false, noteWait: () => null };
const waiting: Partial<Env> = { noteWait: () => "話者の分析が終わったら" };

/** 出来事を順に渡す（patch: 前提。省けば待つ）。最後の状態と、すべての命令 */
function run(s: ChatRunState, events: RunEvent[], patch: Partial<Env> = waiting): { s: ChatRunState; effects: Effect[] } {
  let seq = 0;
  const effects: Effect[] = [];
  for (const event of events) {
    const done = step(s, event, { ...env, ...patch, newId: () => `n${++seq}` });
    s = done.state;
    effects.push(...done.effects);
  }
  return { s, effects };
}
const inside = (text: string, when: "idle" | "now" | "later" = "idle") => ({ type: "send" as const, when, message: { text, options: {}, attachments: [], marks: {} } });
const user = (text: string, when: "idle" | "now" | "later" = "idle"): RunEvent => ({ ...inside(text, when), fromUser: true });
const row = (text: string, extra: object = {}) => ({ ...newMessage(env, text, {}, []), id: text, ...extra });
const queued = (...later: ReturnType<typeof row>[]): ChatRunState => ({ ...initialRunState(), outbox: { ...EMPTY_OUTBOX, later } });
const turn = (): ChatRunState => {
  const phase: TurnPhase = { kind: "turn", id: "t", turn: "message", tell: "open", compaction: noCompaction(), stopRequested: false, telling: null, compactBy: null };
  return { ...initialRunState(), phase };
};
const texts = (s: ChatRunState) => s.outbox.later.map((m) => (m.clear ? "(消去)" : m.text));
const kinds = (effects: Effect[]) => effects.map((e) => (e.do === "reply" ? `reply:${e.result}` : e.do === "start_turn" ? `start:${e.item?.text ?? e.turn}` : e.do));
const ended: RunEvent = { type: "turn_ended", outcome: { status: "completed", network: false } };

test("人が送った指示は、送り方に関係なく送った順に送信待ちへ留め、待たなくなったら順に送る", () => {
  const sent = run(initialRunState(), [user("1"), user("2", "now"), user("3", "later")]);
  assert.deepEqual([kinds(sent.effects), sent.s.phase.kind, texts(sent.s), sent.s.gates.note], [["reply:queued", "reply:queued", "reply:queued"], "idle", ["1", "2", "3"], true]);
  const started = run(sent.s, [{ type: "send_next" }], {});
  assert.deepEqual([kinds(started.effects), texts(started.s), started.s.gates.note], [["start:1"], ["2", "3"], false]);
});

test("作業中に送ったものも送信待ちに入り、作業の終わりにまだ待つなら留める。待たなくなっていれば続けて送る", () => {
  const during = run(turn(), [user("1", "now")]);
  assert.deepEqual([kinds(during.effects), texts(during.s), during.s.gates.note], [["reply:queued"], ["1"], false]);
  const held = run(during.s, [ended]);
  assert.deepEqual([held.s.phase.kind, texts(held.s), held.s.gates.note], ["idle", ["1"], true]);
  assert.ok(kinds(run(during.s, [ended], {}).effects).includes("start:1"));
});

test("Kickoff が中から送るものと、消去の指示は待たない。送信待ちに入っていれば、出どころに関係なく順番を待つ", () => {
  assert.deepEqual(kinds(run(initialRunState(), [inside("続き")]).effects), ["reply:sent", "start:続き"]);
  assert.deepEqual(kinds(run(initialRunState(), [user("/clear")]).effects), ["reply:sent", "clear_session"]);
  const later = run(queued(row("中から")), [{ type: "send_next" }]);
  assert.deepEqual([kinds(later.effects), texts(later.s), later.s.gates.note], [[], ["中から"], true]);
  // 消去の行も、始めずに順番のまま残す
  assert.deepEqual(texts(run(queued(row("", { clear: true }), row("次")), [{ type: "send_next" }]).s), ["(消去)", "次"]);
});

test("［すぐ送る］は待たない（その 1 件・まとめて 1 件に）。順に送るは待つ", () => {
  const two = run(queued(row("い"), row("ろ")), [{ type: "send_next" }]).s;
  const one = run(two, [{ type: "queue_send", mode: "now", id: "ろ" }]);
  assert.deepEqual([kinds(one.effects), texts(one.s)], [["reply:sent", "start:ろ"], ["い"]]);
  // その作業が終わったら、残りはまた待つ
  const after = run(one.s, [{ type: "turn_started", turn: "message", compactBy: null }, ended]);
  assert.deepEqual([after.s.phase.kind, texts(after.s), after.s.gates.note], ["idle", ["い"], true]);
  assert.deepEqual(texts(run(two, [{ type: "queue_send", mode: "all" }]).s), []);
  const inOrder = run(two, [{ type: "queue_send", mode: "in_order" }]);
  assert.deepEqual([kinds(inOrder.effects), texts(inOrder.s)], [[], ["い", "ろ"]]);
});

test("待たなくても断るものは先に断り、送信待ちを増やさない（片付け中・切り替え中の「いま」・引き継ぎの確かめ待ち・作業中の when なし）", () => {
  const refused = (s: ChatRunState, e: RunEvent, patch: Partial<Env> = {}) => {
    const done = run(s, [e], { ...waiting, ...patch });
    assert.deepEqual([kinds(done.effects), texts(done.s)], [["reject"], []]);
  };
  refused(initialRunState(), user("1"), { workplaceHeld: () => true });
  refused({ ...initialRunState(), phase: { kind: "preparing", why: "switch_provider", stopRequested: false } }, user("1", "now"));
  refused(initialRunState(), user("1"), { providerHandoff: "uncertain" });
  refused(turn(), user("1"));
});

test("止めている送信待ち・起動したときの確かめでは印を付けない（待ち終わっても動かさない）。送信待ちが空になったら印を外す", () => {
  const paused: ChatRunState = { ...initialRunState(), outbox: { ...EMPTY_OUTBOX, later: [row("い")], paused: true } };
  assert.equal(run(paused, [user("ろ")]).s.gates.note, false);
  const asking: ChatRunState = { ...queued(row("い")), gates: { ...initialRunState().gates, restart: { interrupted: false, queued: true } } };
  assert.equal(run(asking, [{ type: "send_next" }]).s.gates.note, false);
  const held = run(initialRunState(), [user("1")]).s;
  assert.equal(run(held, [{ type: "queue", commands: [{ op: "clear" }] }]).s.gates.note, false);
});

test("信頼で留めるほうを先に見る（回答待ちを出すため）", () => {
  const done = run(initialRunState(), [user("1")], { ...waiting, trustHold: () => ({ message: "信頼するか決めるまで、AI は始められません", awaits: true }) });
  assert.deepEqual([kinds(done.effects), done.s.gates.trust, done.s.gates.note], [["reply:queued", "ask_trust"], true, false]);
});

const reserved = (patch: Partial<MoveReservation> = {}) =>
  row("予約", { move: { ...newReservation({ to: { kind: "main", branch: null, base: null, path: null, label: "本体" }, from: "/w", carry: false, new_chat: false, move_only: false }), ...patch } });
const start: RunEvent = { type: "reserved_start", id: "予約", confirmed: false };

test("ノートの準備の間に押した［移って始める］は、準備が済んだら、一時停止・線・起動したときの確かめが残っていても予約だけを始める", () => {
  const box = queued(reserved({ wait: "stopped" }), row("後ろ"));
  const holds: ChatRunState[] = [
    { ...box, outbox: { ...box.outbox, paused: true } },
    { ...box, outbox: { ...box.outbox, stops: [0] } },
    { ...box, gates: { ...box.gates, restart: { interrupted: false, queued: true } } },
  ];
  for (const hold of holds) {
    const pressed: ChatRunState = run(hold, [start]).s;
    assert.deepEqual([pressed.phase.kind, pressed.gates.note], ["idle", true]);
    // まだ準備が済んでいない・作業場所を片付けているなら、留めたまま
    const still = [run(pressed, [{ type: "send_next" }]), run(pressed, [{ type: "send_next" }], { workplaceHeld: () => true })];
    assert.deepEqual(still.map(({ s, effects }) => [kinds(effects), s.phase.kind, s.gates.workplace]), [[[], "idle", false], [[], "idle", true]]);
    const done = run(pressed, [{ type: "send_next" }], {});
    assert.deepEqual([kinds(done.effects), texts(done.s)], [["run_reserved"], ["予約", "後ろ"]]);
    // 後ろの指示の止まり方は変えない（予約を線の上へ出すので、線は予約のすぐ後ろになる）
    const { paused, stops } = done.s.outbox;
    assert.deepEqual([paused, stops, done.s.gates.restart?.queued], [hold.outbox.paused, hold.outbox.stops.map((k) => k + 1), hold.gates.restart?.queued]);
  }
  // 押していない予約は、準備が済んでも止まったまま
  assert.deepEqual(kinds(run({ ...queued(reserved()), outbox: { ...EMPTY_OUTBOX, later: [reserved()], paused: true } }, [{ type: "send_next" }], {}).effects), []);
});

/** 押したあとの出来事と、準備が済んだときに予約が始まるか。押したあとで「止める」と伝えたものだけが始まらない */
const QUEUE = (...commands: Extract<RunEvent, { type: "queue" }>["commands"]): RunEvent => ({ type: "queue", commands });
const AFTER_PRESS: [name: string, starts: boolean, events: RunEvent[]][] = [
  ["何もしない", true, []],
  ["送信待ちを止める", false, [QUEUE({ op: "set_paused", paused: true })]],
  ["止めてから、自動で送るに戻す", true, [QUEUE({ op: "set_paused", paused: true }), QUEUE({ op: "set_paused", paused: false })]],
  ["自動で送るを選ぶ", true, [QUEUE({ op: "set_paused", paused: false })]],
  ["いちばん上に一時停止を挟む", false, [QUEUE({ op: "set_stops", stops: [0] })]],
  ["予約のあとに一時停止を挟む", true, [QUEUE({ op: "set_stops", stops: [1] })]],
  ["予約のあとに一時停止を付ける", true, [QUEUE({ op: "stop_after", id: "予約", stop: true })]],
  ["後ろの指示と入れ替える", false, [QUEUE({ op: "set_stops", stops: [1] }), QUEUE({ op: "move", ids: ["予約"], to: { index: 1 } })]],
  ["一時停止の下へ動かす", false, [QUEUE({ op: "set_stops", stops: [1] }), QUEUE({ op: "move", ids: ["予約"], to: "bottom" })]],
  ["後ろの指示を消す", true, [QUEUE({ op: "remove", ids: ["後ろ"] })]],
  ["後ろの指示を直す", true, [QUEUE({ op: "edit", id: "後ろ", text: "直した" })]],
  ["圧縮を足す", true, [QUEUE({ op: "add_action", action: "compact", after: null })]],
  ["起動したときの確かめに、止めておくと答える", false, [{ type: "answer_restart", action: "pause", agents: [], workflows: [] }]],
  ["準備の失敗などで、Kickoff が送信待ちを止める", false, [{ type: "set_paused", paused: true }]],
  ["取りやめる", false, [{ type: "reserved_cancel", id: "予約" }]],
  ["止まった作業の再開をやめると答える", true, [{ type: "answer_recovery", allow: false }]],
  ["止まった作業のことを忘れる（消去など）", true, [{ type: "forget_recovery" }]],
  ["つながる", true, [{ type: "online" }]],
];

/** 押す前の送信待ち */
const BEFORE_PRESS: [name: string, state: () => ChatRunState][] = [
  ["止まって待つ予約だけ", () => queued(reserved({ wait: "stopped" }), row("後ろ"))],
  ["全体を止めている", () => ({ ...initialRunState(), outbox: { ...EMPTY_OUTBOX, later: [reserved(), row("後ろ")], paused: true } })],
  ["予約の上に一時停止がある", () => ({ ...initialRunState(), outbox: { ...EMPTY_OUTBOX, later: [reserved(), row("後ろ")], stops: [0] } })],
  ["起動したときの確かめが出ている", () => ({ ...queued(reserved({ wait: "restarted" }), row("後ろ")), gates: { ...initialRunState().gates, restart: { interrupted: false, queued: true } } })],
  ["起動したときの確かめで、止まった作業を続けるかも聞いている", () => ({ ...queued(reserved({ wait: "restarted" }), row("後ろ")), gates: { ...initialRunState().gates, restart: { interrupted: true, queued: true } } })],
  ["起動したときの確かめで、止まった作業を続けるかと、先頭の予約のことを聞いている", () => ({ ...queued(reserved({ wait: "restarted" }), row("後ろ")), gates: { ...initialRunState().gates, restart: { interrupted: true, queued: false, reserved: true } } })],
  ["止まった作業を再開するか聞いている", () => ({ ...queued(reserved(), row("後ろ")), gates: { ...initialRunState().gates, recovery: gateAt({ at: "asking" }) } })],
  ["つながるのを待っている", () => ({ ...queued(reserved(), row("後ろ")), gates: { ...initialRunState().gates, recovery: gateAt({ at: "wait", for: { kind: "online" }, then: "resume" }) } })],
];
const gateAt = (step: RecoveryGate["step"]): RecoveryGate => ({ reason: "reconnect", holds: true, step, attempts: 0, agents: {}, workflows: [] });

const press = (s: ChatRunState) => run(s, [{ ...start, confirmed: true }]);
/** 押したあとに起動したときの確かめが残っていなければ（はじめからない・予約のことだけを聞いていた）、その答えは届かない */
const reaches = (state: ChatRunState, [event]: RunEvent[]) => event?.type !== "answer_restart" || press(state).s.gates.restart !== null;

test.each(BEFORE_PRESS.flatMap(([before, state]) => AFTER_PRESS.filter(([, , events]) => reaches(state(), events)).map(([after, starts, events]) => [before, after, starts, state, events] as const)))("準備を待つ間に［移って始める］を押す（%s）→ %s → 準備が済んだら始まるか: %s", (before, _after, starts, state, events) => {
  const pressed = press(state());
  // 押したら、止まった作業の再開はやめる（移した先で、前の場所の続きを頼まない）
  const forgot = before.includes("続けるか") ? ["resume_pending"] : before.includes("再開するか") ? ["withdraw_ask"] : [];
  assert.deepEqual([pressed.s.phase.kind, pressed.s.gates.recovery, pressed.s.gates.restart?.interrupted ?? false, kinds(pressed.effects)], ["idle", null, false, forgot]);
  const later = run(pressed.s, events);
  assert.ok(!kinds(later.effects).some((k) => k === "run_reserved" || k.startsWith("start:")));
  const done = run(later.s, [{ type: "send_next" }], {});
  assert.equal(kinds(done.effects).includes("run_reserved"), starts, JSON.stringify(later.s.outbox));
});

test("移り終えた予約の［送る］を、ノートの準備の間に押しても、起動したときの「止まった作業を続けるか」は取り下げる（残すと、再開が先に始まる）", () => {
  const asking: ChatRunState = { ...queued(reserved({ stage: "moved", wait: "unsent" })), gates: { ...initialRunState().gates, restart: { interrupted: true, queued: true } } };
  const pressed = run(asking, [start]);
  assert.deepEqual([pressed.s.phase.kind, pressed.s.gates.restart?.interrupted ?? false, kinds(pressed.effects)], ["idle", false, ["resume_pending"]]);
});

test("［移って始める］を押したあとで、送信待ちを止めた・別の作業が途中で止まったら、押したことにしない", () => {
  const pressed = run(queued(reserved({ wait: "stopped" })), [start]).s;
  const paused = run(pressed, [{ type: "queue", commands: [{ op: "set_paused", paused: true }] }]).s;
  assert.deepEqual(kinds(run(paused, [{ type: "send_next" }], {}).effects), []);
  // 自動で送るに戻しただけなら、押したまま
  assert.equal(reservedRowOf(run(pressed, [{ type: "queue", commands: [{ op: "set_paused", paused: false }] }]).s.outbox.later)?.move.start_pressed, true);
  // 止めてある送信待ちで押したあと、別の作業が途中で止まり、その次の作業が最後まで終わっても、止めたまま
  const held = run({ ...queued(reserved({ wait: "stopped" })), outbox: { ...EMPTY_OUTBOX, later: [reserved({ wait: "stopped" })], paused: true } }, [start]).s;
  const halted = run({ ...held, phase: turn().phase }, [{ type: "turn_ended", outcome: { status: "cancelled", network: false } }]).s;
  assert.equal(reservedRowOf(halted.outbox.later)?.move.wait, "stopped");
  const again = run({ ...halted, phase: turn().phase }, [ended], {});
  assert.deepEqual([again.s.phase.kind, reservedRowOf(again.s.outbox.later)?.move.wait], ["idle", null]);
});

test("［移って始める］を押して準備を待つ間に、取りやめた・アプリを起動し直したら、準備が済んでも始めない", () => {
  const pressed = run(queued(reserved({ wait: "failed", work: { branch: "feat/x" } })), [start]).s;
  const cancelling = run(pressed, [{ type: "reserved_cancel", id: "予約" }, { type: "send_next" }], {});
  assert.deepEqual(kinds(cancelling.effects), ["clean_reserved"]);
  const restored = restoreRow(reservedRowOf(pressed.outbox.later)!).move;
  assert.deepEqual([restored?.wait, restored?.start_pressed], ["restarted", undefined]);
});

test("圧縮のあとに前の指示が送られるなら、その作業が最後まで終わると、止まって待つ予約も動く", () => {
  const compacting: ChatRunState = { ...queued(row("前"), reserved({ wait: "stopped" })), phase: { ...(turn().phase as TurnPhase), turn: "compact", tell: "never" } };
  const next = run(compacting, [ended], {});
  assert.ok(kinds(next.effects).includes("start:前"));
  const last = run(next.s, [{ type: "turn_started", turn: "message", compactBy: null }, { type: "sending_done" }, ended], {});
  assert.ok(kinds(last.effects).includes("run_reserved"));
});
