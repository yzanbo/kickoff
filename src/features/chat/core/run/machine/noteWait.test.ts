// 実行の状態機械（step）のうち、ノートの準備を待つ: 人が送った指示と送信待ちから出すものを留める・すぐ送るは待たない・先に断るもの・印を外す所
import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_OUTBOX, newMessage } from "@shared/chat/outbox";
import { step } from "./step";
import { initialRunState, noCompaction } from "./state";
import type { ChatRunState, Effect, Env, RunEvent, TurnPhase } from "./types";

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
