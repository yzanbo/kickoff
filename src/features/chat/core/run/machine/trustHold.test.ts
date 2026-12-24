// 実行の状態機械（step）のうち、プロジェクトの信頼の門: 新しい作業を始めず送信待ちに留める・答えを待つなら回答待ち・断る・伝えるのは止めない
import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_OUTBOX, newMessage } from "@shared/chat/outbox";
import { step } from "./step";
import { initialRunState, noCompaction } from "./state";
import type { ChatRunState, Effect, Env, RunEvent, TrustHold, TurnPhase } from "./types";

const env: Env = { now: "2026-12-11T00:00:00.000Z", newId: () => "id", shuttingDown: false, hasSession: true, hasTurnEndTasks: false, providerHandoff: null, providerHandoffQueued: [], preCompact: null, preCompactSent: false, autoResumeOnReconnect: true, chatFailed: false, trustHold: () => null, workplaceHeld: () => false, noteWait: () => null };
const awaiting: TrustHold = { message: "信頼するか決めるまで、AI は始められません", awaits: true };
const refused: TrustHold = { message: "信頼していないので、AI は使えません", awaits: false };

/** 出来事を順に渡す（hold: 信頼の門の答え。省けば答えを待つ理由で始めない。patch: ほかの前提）。最後の状態と、すべての命令 */
function run(s: ChatRunState, events: RunEvent[], hold: TrustHold | null = awaiting, patch: Partial<Env> = {}): { s: ChatRunState; effects: Effect[] } {
  let seq = 0;
  const effects: Effect[] = [];
  for (const event of events) {
    const done = step(s, event, { ...env, ...patch, newId: () => `n${++seq}`, trustHold: () => hold });
    s = done.state;
    effects.push(...done.effects);
  }
  return { s, effects };
}
const msg = (text: string) => ({ text, options: {}, attachments: [], marks: {} });
const row = (text: string, extra: object = {}) => ({ ...newMessage(env, text, {}, []), id: text, ...extra });
const turn = (patch: Partial<TurnPhase> = {}): ChatRunState => ({ ...initialRunState(), phase: { kind: "turn", id: "t", turn: "message", tell: "open", compaction: noCompaction(), stopRequested: false, telling: null, compactBy: null, ...patch } });
const texts = (s: ChatRunState) => s.outbox.later.map((m) => (m.compact ? "(圧縮)" : m.text));
const kinds = (effects: Effect[]) => effects.map((e) => (e.do === "reply" ? `reply:${e.result}` : e.do === "start_turn" ? `start:${e.item?.text ?? e.turn}` : e.do === "reject" ? `reject:${e.message}` : e.do));
const ended: RunEvent = { type: "turn_ended", outcome: { status: "completed", network: false } };

test("送る・送信待ちの次: 始めずに送信待ちに留め、答えを待つ理由なら回答待ちにする（待たない理由ならしない）。始められるようになったら頭から送る", () => {
  const sent = run(initialRunState(), [{ type: "send", when: "idle", message: msg("1") }]);
  assert.deepEqual([kinds(sent.effects), sent.s.phase.kind, texts(sent.s), sent.s.gates.trust], [["ask_trust", "reply:queued"], "idle", ["1"], true]);
  // 止めずに伝える送り方でも、作業していなければ同じ
  assert.deepEqual(kinds(run(initialRunState(), [{ type: "send", when: "now", message: msg("1") }]).effects), ["ask_trust", "reply:queued"]);
  const pumped = run(sent.s, [{ type: "send_next" }]);
  assert.deepEqual([kinds(pumped.effects), texts(pumped.s)], [["ask_trust"], ["1"]]);
  assert.deepEqual(kinds(run(sent.s, [{ type: "send_next" }], refused).effects), []);
  const started = run(sent.s, [{ type: "send_next" }], null);
  assert.deepEqual([kinds(started.effects), started.s.gates.trust], [["start:1"], false]);
  // 留めた指示を消して送信待ちが空になったら、信頼で留めた印も外す
  assert.equal(run(sent.s, [{ type: "queue", commands: [{ op: "remove", ids: ["n1"] }] }]).s.gates.trust, false);
  // /clear は AI を動かさないので、門に関係なくその場で消去する
  assert.deepEqual(kinds(run(initialRunState(), [{ type: "send", when: "idle", message: msg("/clear") }]).effects), ["reply:sent", "clear_session"]);
});

test("作業の終わり: 預かりは送信待ちの頭へ置き、続けての圧縮はいちばん上に圧縮の行を入れて待つ（作業中に信頼を取り消したとき）", () => {
  const held: ChatRunState = { ...turn({ tell: "closed" }), outbox: { ...EMPTY_OUTBOX, now: [row("預かり")], later: [row("待ち")] } };
  const parked = run(held, [ended]);
  assert.deepEqual([kinds(parked.effects), parked.s.outbox.now.length, texts(parked.s)], [["refresh_usage", "ask_trust"], 0, ["預かり", "待ち"]]);
  const compacting = run(turn({ turn: "pre_compact", compaction: { ...noCompaction(), awaiting: true } }), [ended]);
  assert.deepEqual([kinds(compacting.effects), compacting.s.phase.kind, texts(compacting.s)], [["refresh_usage", "ask_trust"], "idle", ["(圧縮)"]]);
});

test("留めた続けての圧縮: 信頼したら、圧縮前指示を送り直さずに同じ始まり方で圧縮だけをする（利用者が入れた圧縮の行は圧縮前指示から）", () => {
  const pre: Partial<Env> = { preCompact: "ノートを書いて" };
  const triggers = (effects: Effect[]) => effects.flatMap((e) => (e.do === "start_turn" && e.turn === "compact" ? [e.trigger] : []));
  const manual = run(turn({ turn: "pre_compact", compaction: { ...noCompaction(), awaiting: true } }), [ended], awaiting, pre);
  assert.equal(manual.s.outbox.later[0]?.compact_trigger, "manual");
  const resumed = run(manual.s, [{ type: "send_next" }], null, pre);
  assert.deepEqual([kinds(resumed.effects), triggers(resumed.effects)], [["start:compact"], ["manual"]]);
  // 作業の中で自動の圧縮を待っていた（手で頼んでいない）なら、自動の始まり方のまま
  const auto = run(turn({ compaction: { ...noCompaction(), awaiting: true } }), [ended], awaiting, pre);
  assert.deepEqual(triggers(run(auto.s, [{ type: "send_next" }], null, pre).effects), ["auto"]);
  const queued: ChatRunState = { ...initialRunState(), outbox: { ...EMPTY_OUTBOX, later: [row("", { compact: true })] } };
  assert.deepEqual(kinds(run(queued, [{ type: "send_next" }], null, pre).effects), ["start:pre_compact"]);
});

test("断る: 作業していないときの圧縮・送信待ちのすぐ送るは 409（状態は変えない）。作業中に伝える・予約するのは止めない（その作業はもう始まっている）", () => {
  assert.deepEqual(kinds(run(initialRunState(), [{ type: "compact" }]).effects), [`reject:${awaiting.message}`]);
  const queued: ChatRunState = { ...initialRunState(), outbox: { ...EMPTY_OUTBOX, later: [row("い"), row("ろ")] } };
  assert.deepEqual(kinds(run(queued, [{ type: "queue_send", mode: "now", id: "い" }]).effects), [`reject:${awaiting.message}`]);
  const all = run(queued, [{ type: "queue_send", mode: "all" }]);
  assert.deepEqual([kinds(all.effects), texts(all.s)], [[`reject:${awaiting.message}`], ["い", "ろ"]]);
  assert.deepEqual(kinds(run(turn(), [{ type: "send", when: "now", message: msg("あ") }]).effects), ["reply:pending", "tell"]);
  assert.deepEqual(kinds(run(turn(), [{ type: "compact" }]).effects), []);
});

test("起動したときの確かめで続ける: 続ける指示を送信待ちのいちばん上に置いて待つ（信頼したら、送信待ちより先に送る）", () => {
  const waiting: ChatRunState = { ...initialRunState(), outbox: { ...EMPTY_OUTBOX, later: [row("次")] }, gates: { recovery: null, restart: { interrupted: true, queued: true }, trust: false, workplace: false, note: false } };
  const answered = run(waiting, [{ type: "answer_restart", action: "continue", agents: [], workflows: [] }]);
  assert.deepEqual(kinds(answered.effects), ["resume_pending", "ask_trust"]);
  assert.equal(answered.s.outbox.later.length, 2);
  assert.equal(answered.s.outbox.later[1]?.text, "次");
  assert.equal(answered.s.gates.restart, null);
  // 送信待ちを止めていても・すぐあとに線があっても、続ける指示はその上（信頼したら送る）
  const cases: [Partial<ChatRunState["outbox"]>, number[]][] = [[{ stops: [1] }, [2]], [{ paused: true }, [1]]];
  for (const [patch, stops] of cases) {
    const { outbox } = run({ ...waiting, outbox: { ...waiting.outbox, ...patch } }, [{ type: "answer_restart", action: "continue", agents: [], workflows: [] }]).s;
    assert.deepEqual([outbox.later.length, outbox.later[1]?.text, outbox.paused, outbox.stops], [2, "次", false, stops]);
  }
});
