// 一続きの作業（WorkChain）の決まりの表: 新しい指示で新しく始め、止まった作業の続き（自動の再開・起動したときの確かめで続ける）と、
// 作業の続き（圧縮後指示・続けての圧縮・予約した移動のあとの続き）は引き継ぐ。殻を通した保存と起動し直したあとは runner.workChain.test.ts
import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_OUTBOX } from "@shared/chat/outbox";
import type { QueuedMessage } from "@shared/chat/types";
import { parkNow } from "./outbox";
import { step } from "./step";
import { initialRunState, noCompaction } from "./state";
import type { ChatRunState, Effect, Env, RunEvent } from "./types";

const env: Env = { now: "2026-12-01T00:00:00.000Z", newId: () => "id", shuttingDown: false, hasSession: true, hasTurnEndTasks: false, providerHandoff: null, providerHandoffQueued: [], preCompact: null, preCompactSent: false, autoResumeOnReconnect: true, chatFailed: true, trustHold: () => null, workplaceHeld: () => false, noteWait: () => null };
const OLD = { id: "old", started_at: "2026-11-30T00:00:00.000Z" };
function run(s: ChatRunState, events: RunEvent[], e: Partial<Env> = {}): { s: ChatRunState; effects: Effect[] } {
  let seq = 0;
  const effects: Effect[] = [];
  for (const event of events) {
    const done = step(s, event, { ...env, newId: () => `n${++seq}`, ...e });
    s = done.state;
    effects.push(...done.effects);
  }
  return { s, effects };
}
const starts = (effects: Effect[]) => effects.flatMap((e) => (e.do === "start_turn" ? [{ turn: e.turn, chain: e.chain ?? null, item: e.item?.work_chain ?? null }] : []));
const send = (text: string, chain?: typeof OLD): RunEvent => ({ type: "send", when: "idle", message: { text, options: {}, attachments: [], marks: {}, ...(chain ? { chain } : {}) } });
const started = (chain?: typeof OLD): RunEvent => ({ type: "turn_started", turn: "message", compactBy: null, ...(chain ? { chain } : {}) });
const ended = (network = false): RunEvent => ({ type: "turn_ended", outcome: { status: network ? "failed" : "completed", network } });

test("一続きの作業: 動かし始めたら新しく始め（ID と始まった時刻）、引き継ぐものを渡されたらそれにする。新しい指示は引き継がない", () => {
  const fresh = run(initialRunState(null, OLD), [send("1")]);
  assert.deepEqual(starts(fresh.effects), [{ turn: "message", chain: null, item: null }]);
  const chain = run(fresh.s, [started()]).s.chain;
  assert.deepEqual([chain?.id !== OLD.id, chain?.started_at], [true, env.now]);
  assert.deepEqual(run(fresh.s, [started(OLD)]).s.chain, OLD);
});

test("一続きの作業: 自動の再開は止まった作業のものを引き継ぐ（再開の命令に渡し、殻が送る指示に付けて送る）", () => {
  const stopped = run(initialRunState(null, OLD), [send("1"), started(OLD), ended(true), { type: "online" }]);
  const resume = stopped.effects.find((e) => e.do === "resume_recovery");
  assert.deepEqual(resume?.do === "resume_recovery" && resume.chain, OLD);
  // 殻が chain を付けて送った再開の指示は、その一続きの作業で動かす
  const resent = run(run(stopped.s, [{ type: "recovery_resumed" }]).s, [send("続けて", OLD)]);
  assert.deepEqual(starts(resent.effects), [{ turn: "message", chain: OLD, item: OLD }]);
});

test("一続きの作業: 起動したときの確かめで続けるは、保存しておいたものを引き継ぐ（送るは新しい指示）", () => {
  const interrupted: ChatRunState = { ...initialRunState(null, OLD), gates: { recovery: null, restart: { interrupted: true, queued: false }, trust: false, workplace: false, note: false } };
  assert.deepEqual(starts(run(interrupted, [{ type: "answer_restart", action: "continue", agents: [], workflows: [] }]).effects), [{ turn: "message", chain: OLD, item: OLD }]);
  // 信頼で始められなければ、続ける指示を送信待ちのいちばん上に置いても引き継ぐ
  const held = run(interrupted, [{ type: "answer_restart", action: "continue", agents: [], workflows: [] }], { trustHold: () => ({ message: "信頼してください", awaits: true }) });
  assert.deepEqual(held.s.outbox.later.map((m) => m.work_chain), [OLD]);
});

test("一続きの作業: 圧縮後指示・続けての圧縮・予約した移動のあとの続きは作業の続きなので引き継ぎ、手で頼んだ圧縮は新しく始める", () => {
  const busy = run(initialRunState(), [send("1"), started(OLD)]).s;
  // 圧縮後指示: 作業の終わりに新しい作業として送っても引き継ぐ
  const compacted = run(busy, [{ type: "compacted", post: "読み直す", compactRun: false }, ended()]);
  assert.deepEqual(starts(compacted.effects), [{ turn: "post_compact", chain: OLD, item: OLD }]);
  // 圧縮前指示の作業が最後まで終わって続けて圧縮する: 引き継ぐ
  const awaiting: ChatRunState = { ...busy, phase: { kind: "turn", id: "t", turn: "message", tell: "open", compaction: { ...noCompaction(), awaiting: true }, stopRequested: false, telling: null, compactBy: null } };
  assert.deepEqual(starts(run(awaiting, [ended()]).effects), [{ turn: "compact", chain: OLD, item: null }]);
  // 手で頼んだ圧縮: 新しく始める
  const idle = run(busy, [ended()]).s;
  assert.deepEqual(starts(run(idle, [{ type: "compact" }]).effects), [{ turn: "compact", chain: null, item: null }]);
  // 予約した移動のあとの続き（預かりの頭に置き、作業の終わりに送る）
  assert.deepEqual(run(idle, [{ type: "continuation", text: "続き", afterFinish: false }]).s.outbox.now.map((m) => m.work_chain), [OLD]);
});

test("一続きの作業: 送れない終わり方で預かりを送信待ちへ置いても、引き継ぐものと、再開を頼んだワークフローは残す", () => {
  const item: QueuedMessage = { id: "a", text: "続き", options: {}, attachments: [], created_at: env.now, workplace_continuation: true, work_chain: OLD };
  const parked = parkNow({ ...EMPTY_OUTBOX, now: [item, { ...item, id: "b", text: "いま", workplace_continuation: undefined, work_chain: undefined, resume_workflows: ["w1"] }] }, env);
  assert.deepEqual(parked.later.map((m) => [m.text, m.work_chain ?? null]), [["続き", OLD], ["いま", null]]);
  assert.deepEqual(parked.later.map((m) => m.resume_workflows), [undefined, ["w1"]]);
});
