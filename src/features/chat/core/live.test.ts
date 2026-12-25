import assert from "node:assert/strict";
import { test } from "vitest";
import { testStore } from "@/app/core/testing/testStore";
import { isBusyPhase, type ChatLive, type PrepareReason } from "@shared/chat/chatLive";
import { compactionAtStart, holdOf, noCompaction } from "@/features/chat/core/run/machine/state";
import type { TurnPhase } from "@/features/chat/core/run/machine/types";
import { newMessage } from "@shared/chat/outbox";
import { newReservation, type MoveReservation } from "@shared/chat/reservation";
import type { QueuedMessage } from "@shared/chat/types";
import type { ChatRun } from "@/features/chat/core/run/chatRun";
import { ChatRuns } from "@/features/chat/core/run/chatRuns";

/** 作業中の様子のうち、段階と預かる理由に関わる欄 */
const pick = (live: ChatLive) => ({
  phase: live.phase,
  preparing_for: live.preparing_for,
  compact_by: live.compact_by,
  hold: live.hold,
  compaction: live.compaction,
  input_closed: live.input_closed,
  compacting: live.compacting?.trigger ?? null,
});

const idle: ReturnType<typeof pick> = { phase: "idle", preparing_for: null, compact_by: null, hold: null, compaction: { awaiting: false, after_turn: false }, input_closed: false, compacting: null };
const env = { now: "2026-11-22T00:00:00.000Z", newId: () => "h1" };

/** 作業中の段階を置く（指定のない欄はふつうの作業の始まり） */
const turn =
  (patch: Partial<TurnPhase> = {}) =>
  (r: ChatRun) =>
    r.commit({ ...r.run, phase: { kind: "turn", id: "t", turn: "message", tell: "opening", compaction: noCompaction(), stopRequested: false, telling: null, compactBy: null, ...patch } });
const preparing = (why: PrepareReason) => (r: ChatRun) => r.commit({ ...r.run, phase: { kind: "preparing", why, stopRequested: false } });

/** 圧縮の様子（書いた欄のほかは立っていない） */
const compaction = (patch: Partial<ChatLive["compaction"]>): ChatLive["compaction"] => ({ awaiting: false, after_turn: false, ...patch });

/** 段階 × 預かる理由: 作業中の状態を作り、段階・預かる理由・圧縮の様子・足す関数を比べる */
const CASES: { name: string; arrange: (r: ChatRun) => void; want: Partial<ReturnType<typeof pick>> }[] = [
  { name: "作業していない", arrange: () => {}, want: {} },
  { name: "送る準備", arrange: preparing("send"), want: { phase: "preparing", preparing_for: "send" } },
  { name: "親の会話を写している", arrange: preparing("inherit"), want: { phase: "preparing", preparing_for: "inherit", hold: "inherit" } },
  { name: "ふつうの作業", arrange: turn(), want: { phase: "running" } },
  { name: "自動の圧縮の前の指示を足した", arrange: turn({ compaction: { ...noCompaction(), awaiting: true } }), want: { phase: "awaiting_compact", compact_by: "auto", hold: "compact", compaction: compaction({ awaiting: true }) } },
  {
    name: "作業中に手で頼んだ圧縮の圧縮前指示を伝えた",
    arrange: turn({ compaction: { ...noCompaction(), awaiting: true, afterTurn: true } }),
    want: { phase: "awaiting_compact", compact_by: "manual", hold: "compact", compaction: compaction({ awaiting: true, after_turn: true }) },
  },
  {
    name: "手で圧縮する実行（作業の終わりに続けた自動の圧縮）",
    arrange: turn({ turn: "compact", tell: "never", compaction: compactionAtStart("compact"), compactBy: "auto" }),
    want: { phase: "awaiting_compact", compact_by: "auto", hold: "compact", compaction: compaction({ awaiting: true }) },
  },
  {
    name: "圧縮中",
    arrange: turn({ compaction: { ...noCompaction(), running: { since: env.now, trigger: "auto" } } }),
    want: { phase: "compacting", hold: "compact", compacting: "auto" },
  },
  { name: "圧縮後指示の作業", arrange: turn({ turn: "post_compact", compaction: compactionAtStart("post_compact") }), want: { phase: "running" } },
  { name: "入力が閉じた", arrange: turn({ tell: "closed" }), want: { phase: "running", hold: "closed", input_closed: true } },
  {
    name: "預かった指示を書き直している",
    arrange: (r) => {
      turn()(r);
      r.commit({ ...r.run, outbox: { ...r.outbox, now: [newMessage(env, "いま", {}, [])] }, editing: { now: ["h1"], later: [] } });
    },
    want: { phase: "running", hold: "editing" },
  },
];

for (const c of CASES) {
  test(`作業中の様子: ${c.name}の段階・預かる理由・圧縮の様子`, () => {
    const store = testStore();
    const project = store.projects.create({ name: "demo", repo_path: "/tmp/demo", provider: "claude" });
    const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "A", status: "running", model: null });
    const runtimes = new ChatRuns({ store });
    const runtime = runtimes.get(chat.id);
    c.arrange(runtime);
    const live = runtimes.live(chat.id);
    assert.deepEqual(pick(live), { ...idle, ...c.want });
    assert.equal(isBusyPhase(live.phase), runtime.busy);
    assert.equal(live.hold, holdOf(runtime.run));
    assert.deepEqual([live.status, live.provider_handoff, live.now, live.turn_end], ["running", null, runtime.outbox.now, []]);
    runtime.dispose();
  });
}

test("送信待ちの様子: AI の引き継ぎが済むまでは、送れない印を付ける", () => {
  const store = testStore();
  const project = store.projects.create({ name: "demo", repo_path: "/tmp/demo", provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "A", status: "completed", model: null });
  const gate = { state: null as "uncertain" | "ready" | null };
  const runtimes = new ChatRuns({ store, providerHandoff: { pending: () => (gate.state ? { eventId: 1, state: gate.state, provider: "claude" } : null) } });
  const held = () => runtimes.live(chat.id).queue.handoff_held;
  const seen = [held()];
  for (gate.state of ["uncertain", "ready"] as const) seen.push(held());
  assert.deepEqual(seen, [false, true, false]);
  runtimes.get(chat.id).dispose();
});

/** 前の作業が止まって待つ予約が 1 件ある送信待ちで、様子を作る */
function reservedQueue(arrange: (r: ChatRun) => void, held = false) {
  const store = testStore();
  const project = store.projects.create({ name: "demo", repo_path: "/tmp/demo", provider: "claude" });
  const chat = store.chats.create({ project_id: project.id, provider: "claude", title: "A", status: "running", model: null });
  const runtimes = new ChatRuns({ store, workplaceHeld: () => held });
  const run = runtimes.get(chat.id);
  const to = { kind: "new", branch: "feat/x", base: null, path: "/wt", label: "ワークツリー（feat/x）" } as const;
  const row: QueuedMessage = { ...newMessage(env, "実装して", {}, []), move: { ...newReservation({ to, from: null, carry: false, new_chat: false, move_only: false }), wait: "stopped" } };
  run.commit({ ...run.run, outbox: { ...run.outbox, later: [row] } });
  arrange(run);
  const { queue } = runtimes.live(chat.id);
  run.dispose();
  return queue;
}

/** 途中で止まった作業を再開している間、Kickoff が送信待ちを止めている */
const recovering = (r: ChatRun) => r.commit({ ...r.run, gates: { ...r.run.gates, recovery: { reason: "reconnect", holds: true, attempts: 1, agents: {}, workflows: [], step: { at: "idle" } } } });

/** 起動したときの再開の確かめを待っている（queued = 送信待ちを送るかを聞いている） */
const asking = (queued: boolean) => (r: ChatRun) => r.commit({ ...r.run, gates: { ...r.run.gates, restart: { interrupted: true, queued } } });

test("起動したときの確かめで送信待ちを聞いている間だけ、作業が終わっても送らない印を付ける", () => {
  assert.deepEqual([reservedQueue(asking(true)).restart_held, reservedQueue(asking(false)).restart_held, reservedQueue(() => {}).restart_held], [true, undefined, undefined]);
});

test("止まって待つ予約が、いまの作業が最後まで終われば動くか: 自動で再開した作業の間も動く。圧縮だけの作業・止めている途中・利用者が止めた送信待ち・上の線では動かない", () => {
  const follows = (...arrange: ((r: ChatRun) => void)[]) => reservedQueue((r) => arrange.forEach((a) => a(r))).reserved_follows === true;
  assert.deepEqual([follows(turn()), follows(turn(), recovering)], [true, true]);
  assert.equal(follows(turn(), asking(true)), false, "起動したときの確かめで送信待ちを聞いている間は、作業が終わっても送らない");
  assert.deepEqual(
    [follows(), follows(turn({ turn: "compact" })), follows(turn({ stopRequested: true })), follows(turn(), boxOf({ paused: true })), follows(turn(), boxOf({ stops: [0] }))],
    [false, false, false, false, false],
  );
});

// 予約の行を書き換える
const moveOf = (patch: Partial<MoveReservation>) => (r: ChatRun) => r.commit({ ...r.run, outbox: { ...r.outbox, later: r.outbox.later.map((m) => (m.move ? { ...m, move: { ...m.move, ...patch } } : m)) } });
const boxOf = (patch: Partial<ChatRun["outbox"]>) => (r: ChatRun) => r.commit({ ...r.run, outbox: { ...r.outbox, ...patch } });

test("前の作業が止まったほかの理由（用意の失敗・起動し直した）で待つ予約は、別の指示が終わっても動かない", () => {
  const follows = (wait: MoveReservation["wait"]) => reservedQueue((r) => [turn(), moveOf({ wait })].forEach((a) => a(r))).reserved_follows;
  assert.deepEqual([follows("stopped"), follows("failed"), follows("restarted"), follows(null)], [true, undefined, undefined, undefined]);
});

test("移り終えた予約の待つ理由: 一時停止・線・起動したときの確かめは見ずに送るので出さず、ノートの準備は出す。移る前なら出す", () => {
  const waiting = (stage: MoveReservation["stage"], ...arrange: ((r: ChatRun) => void)[]) => reservedQueue((r) => [moveOf({ stage, wait: null }), ...arrange].forEach((a) => a(r))).waiting;
  const holds = [boxOf({ paused: true }), boxOf({ stops: [0] }), asking(true), recovering];
  assert.deepEqual(holds.map((hold) => waiting("waiting", hold)), ["paused", "paused", "hold", "recovery"]);
  assert.deepEqual(holds.map((hold) => waiting("moved", hold)), [null, null, null, null]);
  const note = (r: ChatRun) => r.commit({ ...r.run, gates: { ...r.run.gates, note: true } });
  assert.equal(waiting("moved", boxOf({ paused: true }), note), "note");
});

test("送信待ちを止めているのが、止まった作業を再開している間だけなら、そう分かる印を付ける", () => {
  const until = (...arrange: ((r: ChatRun) => void)[]) => {
    const queue = reservedQueue((r) => arrange.forEach((a) => a(r)));
    return [queue.paused, queue.paused_until_end ?? false];
  };
  const pausedByUser = (r: ChatRun) => r.commit({ ...r.run, outbox: { ...r.outbox, paused: true } });
  assert.deepEqual([until(turn(), recovering), until(recovering), until(turn({ stopRequested: true }), recovering), until(turn(), recovering, pausedByUser), until(turn())], [
    [true, true],
    [true, false],
    [true, false],
    [true, false],
    [false, false],
  ]);
});

test("作業場所の片付け中なら、予約を進められない印を付ける（予約がなければ付けない）", () => {
  const none = (r: ChatRun) => r.commit({ ...r.run, outbox: { ...r.outbox, later: [] } });
  assert.deepEqual([reservedQueue(() => {}, true).workplace_held, reservedQueue(() => {}).workplace_held, reservedQueue(none, true).workplace_held], [true, undefined, undefined]);
});

test("圧縮の作業でも、予約より前の送信待ちにふつうの指示が残っていれば、それが送られて終わるので予約も動く", () => {
  const plain = newMessage(env, "前", {}, []);
  const follows = (front: QueuedMessage[], now: QueuedMessage[] = []) =>
    reservedQueue((r) => {
      turn({ turn: "compact" })(r);
      r.commit({ ...r.run, outbox: { ...r.outbox, later: [...front, ...r.outbox.later], now } });
    }).reserved_follows === true;
  assert.equal(follows([plain]), true);
  // 圧縮・消去の行だけでは、頼んだ作業が終わったことにならない。預かりは、圧縮後指示の作業に足されることがあるので、動くとは言わない
  assert.deepEqual([follows([{ ...plain, compact: true }]), follows([{ ...plain, clear: true }]), follows([], [plain])], [false, false, false]);
});

test("［移って始める］を押して準備を待つ予約の待つ理由: 一時停止・線・起動したときの確かめは見ずに、ノートの準備を出す", () => {
  const note = (r: ChatRun) => r.commit({ ...r.run, gates: { ...r.run.gates, note: true } });
  for (const hold of [boxOf({ paused: true }), boxOf({ stops: [0] }), asking(true)]) {
    assert.equal(reservedQueue((r) => [moveOf({ wait: null, start_pressed: true }), hold, note].forEach((a) => a(r))).waiting, "note");
  }
});

test("前のふつうの指示がノートの準備・作業場所の片付けだけを待っているなら、止まって待つ予約も、済めば続けて動く。ほかの待ち・圧縮だけなら動くと言わない", () => {
  const plain = newMessage(env, "前", {}, []);
  const gate = (patch: Partial<ChatRun["run"]["gates"]>) => (r: ChatRun) => r.commit({ ...r.run, gates: { ...r.run.gates, ...patch } });
  const queue = (front: QueuedMessage[], ...arrange: ((r: ChatRun) => void)[]) =>
    reservedQueue((r) => {
      r.commit({ ...r.run, outbox: { ...r.outbox, later: [...front, ...r.outbox.later] } });
      arrange.forEach((a) => a(r));
    });
  const follows = (front: QueuedMessage[], ...arrange: ((r: ChatRun) => void)[]) => queue(front, ...arrange).reserved_follows === true;
  const editing = (r: ChatRun) => r.commit({ ...r.run, editing: { ...r.run.editing, later: [plain.id] } });
  assert.deepEqual([follows([plain], gate({ note: true })), follows([plain], gate({ workplace: true }))], [true, true]);
  assert.deepEqual(
    [follows([plain]), follows([plain], gate({ trust: true })), follows([plain], gate({ note: true, trust: true })), follows([{ ...plain, compact: true }], gate({ note: true })), follows([], gate({ note: true }))],
    [false, false, false, false, false],
  );
  assert.deepEqual(
    [boxOf({ paused: true }), boxOf({ stops: [1] }), asking(true), recovering, editing].map((hold) => follows([plain], gate({ note: true }), hold)),
    [false, false, false, false, false],
  );
});

test("移る前の予約が頭なら、前にいた指示が残した信頼の印を待つ理由にしない（信頼は移った先で見る）。移り終えた予約なら出す", () => {
  const waiting = (move: Partial<MoveReservation>, note = false) =>
    reservedQueue((r) => [moveOf({ wait: null, ...move }), (x: ChatRun) => x.commit({ ...x.run, gates: { ...x.run.gates, trust: true, note } })].forEach((a) => a(r))).waiting;
  assert.deepEqual([waiting({}), waiting({}, true), waiting({ start_pressed: true }, true), waiting({ stage: "moved" })], [null, "note", "note", "trust"]);
});
