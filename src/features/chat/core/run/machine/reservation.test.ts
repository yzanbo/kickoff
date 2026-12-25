// 作業場所を移してから送る予約の移り変わりの表（用意そのものは偽物も使わず、命令 run_reserved と、終わりの出来事 reserved_ended で表す）
import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_OUTBOX, newMessage, restoreOutbox, type Outbox } from "@shared/chat/outbox";
import { isUnreadableMove, newReservation, RESERVATION_STAGES, RESERVATION_WAITS, reservedRowOf, restoreRow, type MoveReservation, type ReservedRow } from "@shared/chat/reservation";
import { step } from "./step";
import { initialRunState, noCompaction, stopsMidWork, waitsToResume } from "./state";
import type { ChatRunState, Effect, Env, RunEvent, TurnOutcome, TurnPhase } from "./types";

const env: Env = { now: "2026-12-25T00:00:00.000Z", newId: () => "id", shuttingDown: false, hasSession: true, hasTurnEndTasks: false, providerHandoff: null, providerHandoffQueued: [], preCompact: null, preCompactSent: false, autoResumeOnReconnect: true, chatFailed: false, trustHold: () => null, workplaceHeld: () => false, noteWait: () => null };
let seq = 0;
function run(s: ChatRunState, events: RunEvent[], e: Partial<Env> = {}): { s: ChatRunState; effects: Effect[] } {
  const effects: Effect[] = [];
  for (const event of events) {
    const done = step(s, event, { ...env, newId: () => `n${++seq}`, ...e });
    s = done.state;
    effects.push(...done.effects);
  }
  return { s, effects };
}
const row = (text: string, extra: object = {}) => ({ ...newMessage(env, text, {}, []), id: text, ...extra });
const reserved = (patch: Partial<MoveReservation> = {}): ReservedRow => ({
  ...row("予約"),
  move: { ...newReservation({ to: { kind: "new", branch: "feat/x", base: null, path: "/w/feat-x", label: "新しいワークツリー（feat/x）" }, from: null, carry: false, new_chat: false, move_only: false }), ...patch },
});
const state = (later: Outbox["later"], patch: Partial<Outbox> = {}, rest: Partial<ChatRunState> = {}): ChatRunState => ({ ...initialRunState(), outbox: { ...EMPTY_OUTBOX, later, ...patch }, ...rest });
const turn = (patch: Partial<TurnPhase> = {}): TurnPhase => ({ kind: "turn", id: "t", turn: "message", tell: "open", compaction: noCompaction(), stopRequested: false, telling: null, compactBy: null, ...patch });
const msg = (text: string) => ({ text, options: {}, attachments: [], marks: {} });
const ended = (status: TurnOutcome["status"] = "completed", network = false): RunEvent => ({ type: "turn_ended", outcome: { status, network } });
const before = { status: "completed", error: null, failure_handling: null } as const;
const moved: RunEvent[] = [{ type: "reserved_moved", id: "予約" }, { type: "reserved_ended", id: "予約", end: { how: "moved", closing: false } }];
const failed: RunEvent = { type: "reserved_ended", id: "予約", end: { how: "failed", error: "作れません", fix: "name", before } };
const start: RunEvent = { type: "reserved_start", id: "予約", confirmed: false };
const cancel: RunEvent = { type: "reserved_cancel", id: "予約" };

const texts = (s: ChatRunState) => s.outbox.later.map((m) => m.text);
const at = (s: ChatRunState) => {
  const move = reservedRowOf(s.outbox.later)?.move;
  return move ? `${move.stage}:${move.wait ?? "-"}` : null;
};
const phase = ({ phase: p }: ChatRunState) => (p.kind === "preparing" ? `${p.kind}:${p.why}` : p.kind);
const kinds = (effects: Effect[]) => effects.map((e) => (e.do === "start_turn" ? `start:${e.item?.text ?? e.turn}` : e.do === "reject" ? `reject:${e.status}` : e.do === "reserved_gone" ? `gone:${e.gone.why}` : e.do));

test("手の空いたチャットへ予約する: すぐ用意に入り、移り終えたら頼む文を 1 回だけ送る", () => {
  const made = run(initialRunState(), [{ type: "reserve", item: reserved() }]);
  assert.deepEqual([kinds(made.effects), phase(made.s), at(made.s)], [["run_reserved"], "preparing:reserved_move", "making:-"]);
  const done = run(made.s, moved);
  assert.deepEqual([kinds(done.effects), phase(done.s), texts(done.s), done.s.sending?.item.text], [["start:予約"], "preparing:send", [], "予約"]);
});

test("作業中のチャットへ予約する: 後ろに並び、前の指示を元の場所で済ませてから移る。2 件目の予約は断る", () => {
  const busy = run(state([row("前")], {}, { phase: turn() }), [{ type: "reserve", item: reserved() }]);
  assert.deepEqual([kinds(busy.effects), texts(busy.s)], [[], ["前", "予約"]]);
  assert.deepEqual(kinds(run(busy.s, [{ type: "reserve", item: { ...reserved(), id: "2" } }]).effects), ["reject:409"]);
  const first = run(busy.s, [ended()]);
  assert.deepEqual(kinds(first.effects), ["refresh_usage", "start:前"]);
  const second = run({ ...first.s, phase: turn(), sending: null }, [ended()]);
  assert.deepEqual([kinds(second.effects), at(second.s)], [["refresh_usage", "run_reserved"], "making:-"]);
});

test("用意の間に「止めずに伝える」で送った指示は、頼む文を先に送ってから送る", () => {
  const { s, effects } = run(state([reserved()]), [{ type: "send_next" }, { type: "send", when: "now", message: msg("途中") }, ...moved]);
  assert.deepEqual([kinds(effects).filter((k) => k.startsWith("start:")), s.sending?.item.text, s.outbox.now.map((m) => m.text)], [["start:予約"], "予約", ["途中"]]);
  assert.deepEqual(kinds(run({ ...s, phase: turn(), sending: null }, [ended()]).effects), ["refresh_usage", "start:途中"]);
});

test("移すだけの予約: 移り終えたら行を消し、後ろの指示へ続ける", () => {
  const s = run(state([reserved({ move_only: true }), row("次")]), [{ type: "send_next" }, ...moved]);
  assert.deepEqual([kinds(s.effects), texts(s.s)], [["run_reserved", "start:次"], []]);
});

test("作業が途中で止まった: 移らずに待つ。次の指示の作業が最後まで終われば自動で移るが、圧縮だけでは移らない", () => {
  const stopped = run(state([reserved()], {}, { phase: turn() }), [ended("cancelled")]);
  assert.deepEqual([at(stopped.s), phase(stopped.s)], ["waiting:stopped", "idle"]);
  assert.equal(at(run({ ...stopped.s, phase: turn({ turn: "compact", tell: "never" }) }, [ended()]).s), "waiting:stopped");
  assert.equal(at(run({ ...stopped.s, phase: turn() }, [ended("failed")]).s), "waiting:stopped");
  assert.equal(at(run({ ...stopped.s, phase: turn() }, [ended()]).s), "making:-");
  // 予約より前の指示は、いまどおり動く
  assert.deepEqual(kinds(run(state([row("前"), reserved()], {}, { phase: turn() }), [ended("cancelled")]).effects), ["refresh_usage", "start:前"]);
});

test("通信が切れて止まった: 再開した作業が最後まで終わったら、後ろの指示も止めずに続ける。別の指示を送ったら、後ろだけを予約のあとで止める", () => {
  const cut = run(state([reserved(), row("後ろ")], {}, { phase: turn() }), [ended("failed", true)]);
  assert.deepEqual([at(cut.s), cut.s.gates.recovery?.holds], ["waiting:stopped", true]);
  const resumed = run({ ...cut.s, phase: turn() }, [ended()]);
  assert.deepEqual([at(resumed.s), resumed.s.outbox.stops, resumed.s.outbox.paused], ["making:-", [], false]);
  const own = run(cut.s, [{ type: "forget_recovery" }]);
  assert.deepEqual([own.s.outbox.stops, own.s.outbox.paused], [[1], false]);
  const after = run({ ...own.s, phase: turn() }, [ended(), ...moved, { type: "sending_done" }]);
  assert.deepEqual([after.effects.filter((e) => e.do === "start_turn").length, texts(after.s), after.s.outbox.stops], [1, ["後ろ"], [0]]);
});

test("用意に失敗した: 送らずに待ち、別の指示の作業が終わっても動かない。用意の間に届いた指示は後ろへ移す", () => {
  const making = run(state([reserved()]), [{ type: "send_next" }, { type: "send", when: "now", message: msg("途中") }]);
  assert.deepEqual(making.s.outbox.now.map((m) => m.text), ["途中"]);
  const s = run(making.s, [failed]);
  assert.deepEqual([kinds(s.effects), at(s.s), texts(s.s), phase(s.s)], [["reserved_failed"], "waiting:failed", ["予約", "途中"], "idle"]);
  assert.equal(at(run({ ...s.s, phase: turn() }, [ended()]).s), "waiting:failed");
  const retry = run(s.s, [{ ...start, change: { to: { kind: "new", branch: "feat/y", base: null, path: "/w/feat-y", label: "y" } } } as RunEvent]);
  const move = reservedRowOf(retry.s.outbox.later)!.move;
  assert.deepEqual([kinds(retry.effects), move.stage, move.to.branch, move.before], [["restore_status", "run_reserved"], "making", "feat/y", null]);
});

test("［やめる］: 用意の途中なら止める合図を出し、済んだら消す。会話を写し始めたら断る。停止は［やめる］と同じ", () => {
  const making = run(state([reserved(), row("後ろ")]), [{ type: "send_next" }]).s;
  for (const event of [cancel, { type: "cancel" } as RunEvent]) {
    const asked = run(making, [event]);
    assert.deepEqual([kinds(asked.effects), at(asked.s)], [["abort_reserved"], "making:cancelling"]);
    assert.deepEqual(kinds(run(asked.s, [cancel]).effects), ["reject:409"]);
    const done = run(asked.s, [{ type: "reserved_ended", id: "予約", end: { how: "cancelled", error: null } }]);
    assert.deepEqual([kinds(done.effects), texts(done.s), done.s.outbox.paused], [["gone:cancelled", "record"], ["後ろ"], true]);
  }
  const locked = run(making, [{ type: "reserved_locked" }]).s;
  assert.deepEqual(kinds(run(locked, [cancel]).effects), ["reject:409"]);
  // 写し始めたあとの停止は、移り終えてから送らずに止める
  const s = run(locked, [{ type: "cancel" }, ...moved]);
  assert.deepEqual([kinds(s.effects), at(s.s)], [[], "moved:unsent"]);
  const outside = run(s.s, [cancel]);
  assert.deepEqual([kinds(outside.effects), texts(outside.s)], [["gone:cancelled", "record"], ["後ろ"]]);
});

test("待っている予約の［やめる］: 作りかけがなければその場で消し、あれば片付けてから消す。片付けられなければ理由を出して残す", () => {
  assert.deepEqual(kinds(run(state([reserved()]), [cancel]).effects), ["gone:cancelled"]);
  const left = state([reserved({ stage: "making", wait: "restarted", work: { branch: "feat/x" } })]);
  const asked = run(left, [cancel]);
  assert.deepEqual([kinds(asked.effects), at(asked.s)], [["clean_reserved"], "making:cancelling"]);
  assert.deepEqual(kinds(run(asked.s, [start]).effects), ["reject:409"]);
  assert.equal(at(run(asked.s, [{ type: "reserved_cleaned", id: "予約", error: "調べられません", notice: null }]).s), "making:failed");
  // 片付けに失敗したあとだけ、片付けずに外せる（やり直したら、また片付けてから）
  const leave: RunEvent = { type: "reserved_cancel", id: "予約", leave: "残した場所" };
  assert.deepEqual(kinds(run(left, [leave]).effects), ["clean_reserved"]);
  const stuck = run(asked.s, [{ type: "reserved_cleaned", id: "予約", error: "調べられません", notice: null }]).s;
  assert.deepEqual([kinds(run(stuck, [cancel]).effects), kinds(run(stuck, [leave]).effects)], [["clean_reserved"], ["record", "gone:cancelled"]]);
  assert.equal(reservedRowOf(run(stuck, [start]).s.outbox.later)?.move.cleanup_failed, false);
  assert.deepEqual(texts(run(asked.s, [{ type: "reserved_cleaned", id: "予約", error: null, notice: null }]).s), []);
});

test("［やめる］の片付けに失敗した予約は、別の作業が最後まで終わっても、起動したときの確かめで送る・続けると答えても進まない（やめたはずの文を送らない）", () => {
  const making = run(state([reserved()]), [start]).s;
  const cut = run(making, [cancel, { type: "reserved_ended", id: "予約", end: { how: "cancelled", error: "調べられません" } }]).s;
  assert.deepEqual([at(cut), reservedRowOf(cut.outbox.later)?.move.cleanup_failed], ["waiting:failed", true]);
  const cleaned = run(state([reserved({ wait: "stopped", work: { branch: "feat/x" } })]), [cancel, { type: "reserved_cleaned", id: "予約", error: "調べられません", notice: null }]).s;
  // 取りやめている途中で終了したものも、起動し直したら同じ形になる
  const quit = state([restoreRow(reserved({ stage: "making", wait: "cancelling", work: { branch: "feat/x" } })) as ReservedRow]);
  for (const stuck of [cut, cleaned, quit]) {
    const other = run({ ...stuck, phase: turn() }, [ended()]);
    assert.deepEqual([reservedRowOf(other.s.outbox.later)?.move.wait, kinds(other.effects).includes("run_reserved")], ["failed", false]);
    for (const action of ["send", "continue"] as const) {
      const asked = { ...stuck, gates: { ...stuck.gates, restart: { interrupted: false, queued: true, reserved: true as const } } };
      assert.equal(kinds(run(asked, [{ type: "answer_restart", action, agents: [], workflows: [] }]).effects).includes("run_reserved"), false);
    }
    assert.ok(kinds(run(stuck, [start]).effects).includes("run_reserved"));
  }
});

test("予約を外したときの後ろの止め方: 前に指示があれば予約の位置に線、なければ全体。後ろがなければ止めない", () => {
  const gone = (later: Outbox["later"], patch: Partial<Outbox> = {}) => {
    const { outbox } = run(state(later, patch, { phase: turn() }), [cancel]).s;
    return [outbox.stops, outbox.paused];
  };
  assert.deepEqual(gone([row("前"), reserved(), row("後ろ")]), [[1], false]);
  assert.deepEqual(gone([reserved(), row("後ろ")]), [[], true]);
  assert.deepEqual(gone([row("前"), reserved()]), [[], false]);
  assert.deepEqual(gone([row("前"), reserved(), row("後ろ")], { paused: true }), [[1], true]);
});

test("片付けに失敗した予約は、依頼が古くなっても片付け直さず、人の答えを待つ（失敗のたびに繰り返さない）", () => {
  const stuck = state([reserved({ wait: "failed", error: "調べられません", cleanup_failed: true, work: { branch: "feat/x" } })]);
  const old = run(stuck, [{ type: "reserved_stale", id: "予約", notice: "状態が変わりました" }]);
  assert.deepEqual([old.effects, at(old.s)], [[], "waiting:failed"]);
  assert.deepEqual(kinds(run(stuck, [cancel]).effects), ["clean_reserved"]);
});

test("失敗の印を戻すときは、印を付けたときの理由と比べる（片付けの失敗で、行の理由が変わったあとでも戻せる）", () => {
  const broken = run(run(state([reserved()]), [start, { type: "reserved_progress", id: "予約", patch: { work: { branch: "feat/x" } } }]).s, [failed]).s;
  const stuck = run(broken, [cancel, { type: "reserved_cleaned", id: "予約", error: "調べられません", notice: null }]).s;
  const quit = state([restoreRow(reservedRowOf(run(broken, [cancel]).s.outbox.later)!)]);
  for (const s of [broken, stuck, quit]) {
    assert.deepEqual(run(s, [start]).effects.filter((e) => e.do === "restore_status"), [{ do: "restore_status", before, error: "作れません" }]);
  }
  const gone = run(stuck, [cancel, { type: "reserved_cleaned", id: "予約", error: null, notice: null }]);
  assert.deepEqual(gone.effects.filter((e) => e.do === "restore_status"), [{ do: "restore_status", before, error: "作れません" }]);
});

test("保存した形を読めない予約も、作りかけ・新しいチャットの印・画面へ戻す印は残す（やめたときに片付けて文を戻し、移り終えるまで何も始めない）", () => {
  const saved = reserved({ new_chat: true, from_draft: { titled: true }, renamed: true, stage: "making", work: { branch: "feat/x" }, before });
  const read = (move: object) => restoreRow({ ...saved, move: move as MoveReservation }) as ReservedRow;
  for (const broken of [{ ...saved.move, stage: "まだない段階" }, { ...saved.move, to: undefined }, { ...saved.move, wait: "まだない理由" }]) {
    const { move } = read(broken);
    assert.deepEqual([move.wait, move.new_chat, move.from_draft, move.renamed, move.work, move.before, isUnreadableMove(move)], ["failed", true, { titled: true }, true, { branch: "feat/x" }, before, true]);
    assert.deepEqual(kinds(run(state([read(broken)]), [cancel]).effects), ["clean_reserved"]);
    assert.equal(kinds(run(state([read(broken)]), [{ type: "send", when: "now", message: msg("別の") }]).effects).some((k) => k.startsWith("start:")), false);
  }
  // 持っていく変更・移るだけか・失敗の印も残す（選び直してやり直すと、変更を置いていく・ない文を送ろうとする・直した失敗が戻らない）
  const kept = { from: "/old", carry: true, move_only: true, marked_error: "作れません" };
  const { move: read1 } = read({ ...saved.move, ...kept, to: undefined });
  assert.deepEqual({ from: read1.from, carry: read1.carry, move_only: read1.move_only, marked_error: read1.marked_error }, kept);
  // 移り終えていた新しいチャットは、もう初めの場所にいる
  assert.equal(read({ ...saved.move, stage: "moved", to: null }).move.new_chat, false);
  for (const nothing of ["こわれた", null, []]) assert.equal(isUnreadableMove(read(nothing as object).move), true);
});

test("送信待ちから消したときも［やめる］と同じ。すべて消すなら、ほかの行も消す", () => {
  for (const command of [{ op: "clear" as const }, { op: "remove" as const, ids: ["予約", "後ろ", "前"] }]) {
    const s = run(state([row("前"), reserved(), row("後ろ")], {}, { phase: turn() }), [{ type: "queue", commands: [command] }]);
    assert.deepEqual([kinds(s.effects), texts(s.s), s.s.outbox.paused], [["gone:cancelled"], [], false]);
  }
});

test("［移って始める］: 一時停止・線・起動したときの確かめが残っていても、予約だけを動かして頼む文を 1 回送る。残りの指示は止めたまま", () => {
  for (const patch of [{ paused: true }, { stops: [0] }]) {
    const s = state([reserved({ wait: "restarted" }), row("後ろ")], patch, {});
    const asked = { ...s, gates: { ...s.gates, restart: { interrupted: false, queued: true } } };
    const sent = run(asked, [start, ...moved, { type: "sending_done" }]);
    assert.deepEqual(kinds(sent.effects), ["run_reserved", "start:予約"]);
    const rest = run({ ...sent.s, phase: turn() }, [ended()]);
    assert.deepEqual([kinds(rest.effects), texts(rest.s)], [["refresh_usage"], ["後ろ"]]);
  }
  // 前に指示が残っていれば、確かめるまで断る
  const behind = state([row("前"), reserved()], { paused: true });
  assert.deepEqual(kinds(run(behind, [start]).effects), ["reject:409"]);
  assert.deepEqual(texts(run(behind, [{ ...start, confirmed: true } as RunEvent]).s), ["予約", "前"]);
  assert.deepEqual(kinds(run(state([reserved()], {}, { phase: turn() }), [start]).effects), ["reject:409"]);
});

test("用意が始まったら先頭に固定する: いちばん上に入れる操作は予約のすぐ後ろに入り、前へ動かすのは断る", () => {
  const making = run(state([reserved(), row("a"), row("b")]), [{ type: "send_next" }]).s;
  const s = run(making, [{ type: "compact" }, { type: "clear", pump: true }]);
  assert.deepEqual([texts(s.s)[0], s.s.outbox.later.slice(1, 3).map((m) => (m.compact ? "圧縮" : m.clear ? "消去" : m.text))], ["予約", ["消去", "圧縮"]]);
  const move = (to: "top" | { index: number }, id = "b"): RunEvent => ({ type: "queue", commands: [{ op: "move", ids: [id], to }] });
  assert.deepEqual([move("top"), move({ index: 0 }), move({ index: 2 }, "予約")].map((e) => kinds(run(making, [e]).effects)), [["reject:409"], ["reject:409"], ["reject:409"]]);
  assert.deepEqual(texts(run(making, [move({ index: 1 })]).s), ["予約", "b", "a"]);
  // 移り終えたら、間に入ったものより先に頼む文を送る
  assert.deepEqual(kinds(run(s.s, moved).effects), ["start:予約"]);
});

test("予約をまたぐ「まとめる」「まとめて送る」と、書き直し・［すぐ送る］は断る", () => {
  const s = state([row("前"), reserved(), row("後ろ"), row("後ろ2")], {}, { phase: turn() });
  const rejected = (event: RunEvent) => kinds(run(s, [event]).effects).some((k) => k.startsWith("reject"));
  assert.ok(rejected({ type: "queue", commands: [{ op: "merge", ids: ["前", "後ろ"] }] }));
  assert.ok(!rejected({ type: "queue", commands: [{ op: "merge", ids: ["後ろ", "後ろ2"] }] }));
  assert.ok(rejected({ type: "queue", commands: [{ op: "edit", id: "予約", text: "x" }] }));
  assert.ok(rejected({ type: "queue_send", mode: "all" }));
  assert.ok(rejected({ type: "queue_send", mode: "all", ids: ["前", "後ろ"] }));
  assert.ok(rejected({ type: "queue_send", mode: "now", id: "予約" }));
});

test("移り終えたあとの信頼の答え待ち: 行を残して待ち、信頼したら送る。送れなかったら「まだ送っていない」で先頭に残す", () => {
  const making = run(state([reserved(), row("後ろ")]), [{ type: "send_next" }]).s;
  const held = run(making, moved, { trustHold: () => ({ message: "信頼しますか", awaits: true }) });
  assert.deepEqual([kinds(held.effects), at(held.s), held.s.gates.trust], [["ask_trust"], "moved:-", true]);
  const sent = run(held.s, [{ type: "send_next" }]);
  assert.deepEqual(kinds(sent.effects), ["start:予約"]);
  const unsent = run(sent.s, [{ type: "reserved_unsent", error: "前の担当が作業中です" }]);
  assert.deepEqual([at(unsent.s), texts(unsent.s), phase(unsent.s), unsent.s.sending], ["moved:unsent", ["予約", "後ろ"], "idle", null]);
  assert.deepEqual(kinds(run(unsent.s, [{ type: "send_next" }]).effects), []);
  assert.deepEqual(kinds(run(unsent.s, [start]).effects), ["start:予約"]);
  const misplaced = run(sent.s, [{ type: "reserved_misplaced", error: "本体に戻っています", fix: "target", before }]);
  assert.deepEqual([kinds(misplaced.effects), at(misplaced.s)], [["reserved_failed"], "waiting:failed"]);
  const dropped = run(sent.s, [{ type: "reserved_dropped", notice: "古い依頼です" }]);
  assert.deepEqual([kinds(dropped.effects), dropped.s.outbox.paused], [["record", "gone:stale", "record"], true]);
});

test("移った先を信頼していない: 理由を出して［送る］を待つ。信頼に変われば自動で送り、変わらないまま［送る］を押せば、また理由を出す", () => {
  const refused = { trustHold: () => ({ message: "信頼していません", awaits: false }) };
  const asking = { trustHold: () => ({ message: "信頼しますか", awaits: true }) };
  const recheck: RunEvent = { type: "reserved_trust" };
  const why = (s: ChatRunState) => [at(s), reservedRowOf(s.outbox.later)?.move.error];
  const making = run(state([reserved(), row("後ろ")]), [{ type: "send_next" }]).s;
  // もともと信頼していないときも、聞いたあとで「信頼しない」と答えたときも、同じところで止まる
  const direct = run(making, moved, refused);
  assert.deepEqual([kinds(direct.effects), why(direct.s)], [[], ["moved:unsent", "信頼していません"]]);
  const answered = run(run(making, moved, asking).s, [recheck], refused);
  assert.deepEqual([kinds(answered.effects), why(answered.s)], [[], ["moved:unsent", "信頼していません"]]);
  assert.deepEqual(why(run(answered.s, [start], refused).s), ["moved:unsent", "信頼していません"]);
  assert.deepEqual(kinds(run(answered.s, [recheck]).effects), ["start:予約"]);
  // ほかの理由で送らなかったもの・待つのをやめたもの・起動し直したあとは、信頼に変わっても自動では送らない
  const other = run(run(making, moved).s, [{ type: "reserved_unsent", error: "前の担当が作業中です" }]).s;
  assert.deepEqual(kinds(run(other, [recheck]).effects), []);
  const pressed = run(answered.s, [start, { type: "reserved_unsent", error: "前の担当が作業中です" }, recheck]);
  assert.deepEqual([kinds(pressed.effects), at(pressed.s)], [["start:予約"], "moved:unsent"], "［送る］を押したあとは、信頼を待っていない");
  assert.deepEqual(kinds(run(answered.s, [{ type: "drop_waiting" }, recheck]).effects), []);
  assert.deepEqual(kinds(run(initialRunState(restoreOutbox(answered.s.outbox)), [recheck]).effects), []);
});

test("止まった作業の続きをやめた: 先頭の予約だけが残っていれば、止まったことにして［移って始める］を待つ", () => {
  const gate = { reason: "usage_limit", holds: true, step: { at: "asking" }, attempts: 0, agents: {}, workflows: [] } as const;
  const asked = state([reserved()], {}, { gates: { ...initialRunState().gates, recovery: { ...gate, agents: {}, workflows: [] } } });
  assert.equal(at(run(asked, [{ type: "answer_recovery", allow: false }]).s), "waiting:stopped");
  assert.equal(at(run(asked, [{ type: "forget_recovery" }]).s), "waiting:stopped");
});

test("起動し直した: 動かずに待ち、［送る］なら順番どおりに、［続ける］なら続けた作業が終わってから移る。作りかけの情報は残す", () => {
  const work = { branch: "feat/x" };
  const boot = (patch: Partial<MoveReservation>, interrupted = false) => {
    const s = initialRunState(restoreOutbox({ ...EMPTY_OUTBOX, later: [reserved(patch)] }));
    return { ...s, gates: { ...s.gates, restart: { interrupted, queued: true } } };
  };
  assert.deepEqual([at(boot({ stage: "making", work })), at(boot({ stage: "moved" })), at(boot({ wait: "failed" })), at(boot({ stage: "made", wait: "cancelling" })), at(boot({ stage: "moved", wait: "cancelling" }))], ["making:restarted", "moved:unsent", "waiting:failed", "made:failed", "moved:unsent"]);
  const answer = (action: "send" | "continue" | "pause"): RunEvent => ({ type: "answer_restart", action, agents: [], workflows: [] });
  const sent = run(boot({ stage: "making", work }), [answer("send")]);
  assert.deepEqual([kinds(sent.effects), reservedRowOf(sent.s.outbox.later)!.move.work], [["run_reserved"], work]);
  const continued = run(boot({ stage: "making", work }, true), [answer("continue")]);
  assert.deepEqual([at(continued.s), kinds(continued.effects).some((k) => k.startsWith("start:"))], ["waiting:stopped", true]);
  const paused = run(boot({ stage: "making", work }), [answer("pause")]);
  assert.deepEqual([at(paused.s), paused.s.outbox.paused], ["making:restarted", true]);
  // 読めない形の予約は動かさない
  assert.equal(at(initialRunState(restoreOutbox({ ...EMPTY_OUTBOX, later: [{ ...row("予約"), move: { stage: "?" } as unknown as MoveReservation }] }))), "waiting:failed");
});

test("待つのをやめる（作業場所の片付けなど）: 予約が頭なら、予約は止まったことにして後ろだけを線で止める。用意の途中の終了は、中断した作業に数えない", () => {
  const dropped = run(state([reserved(), row("後ろ")]), [{ type: "drop_waiting" }]);
  assert.deepEqual([at(dropped.s), dropped.s.outbox.stops, dropped.s.outbox.paused, waitsToResume(dropped.s)], ["waiting:stopped", [1], false, false]);
  const paused = run(state([reserved(), row("後ろ")], { paused: true }), [{ type: "drop_waiting" }]);
  assert.deepEqual([paused.s.outbox.stops, paused.s.outbox.paused], [[], true]);
  assert.equal(stopsMidWork(run(state([reserved()]), [{ type: "send_next" }]).s), false);
});

test("移り終わっていない新しいチャットでは、段階・待つ理由・出来事のどの組でも、作業も圧縮も消去も始めない", () => {
  const events: RunEvent[] = [
    { type: "send", when: "idle", message: msg("x") },
    { type: "send", when: "now", message: msg("x") },
    { type: "send", when: "later", message: msg("/clear") },
    { type: "send", when: "later", message: msg("x"), keepWhenHeld: true },
    { type: "queue_send", mode: "now", id: "後ろ" },
    { type: "queue_send", mode: "all" },
    { type: "queue_send", mode: "in_order" },
    { type: "queue", commands: [{ op: "set_paused", paused: false }] },
    { type: "queue", commands: [{ op: "move", ids: ["後ろ"], to: "top" }] },
    { type: "queue", commands: [{ op: "add_action", action: "compact", after: null }] },
    { type: "compact" },
    { type: "clear", pump: true },
    { type: "send_next" },
    { type: "continuation", text: "続き", afterFinish: false },
    { type: "workplace_released" },
    { type: "online" },
    { type: "park_now" },
    { type: "editing", lane: "now", ids: [] },
    { type: "answer_restart", action: "send", agents: [], workflows: [] },
    { type: "answer_restart", action: "continue", agents: [], workflows: [] },
    { type: "drop_waiting" },
    ended(),
    ended("failed", true),
    failed,
  ];
  let tried = 0;
  for (const stage of RESERVATION_STAGES.filter((x) => x !== "moved")) {
    for (const wait of [null, ...RESERVATION_WAITS]) {
      for (const now of [[], [row("預かり")]]) {
        for (const p of [{ kind: "idle" } as const, { kind: "preparing", why: "reserved_move", stopRequested: false } as const, turn()]) {
          const s = state([reserved({ new_chat: true, stage, wait }), row("後ろ")], { now }, { phase: p });
          const asked: ChatRunState = { ...s, gates: { ...s.gates, workplace: true, restart: { interrupted: true, queued: true }, recovery: { reason: "reconnect", holds: false, step: { at: "wait", for: { kind: "online" }, then: "resume" }, attempts: 0, agents: {}, workflows: [] } } };
          for (const first of events) {
            for (const second of events) {
              const { effects, s: end } = run(asked, [first, second], { chatFailed: true });
              // 予約の行そのものを送っても、本体で始まる（送るところへ取り出されても、列からは消える）
              assert.ok(reservedRowOf(end.outbox.later) && !end.sending, `行がなくなった: ${stage}:${wait ?? "-"} ${p.kind} ${first.type} → ${second.type}`);
              const started = effects.filter((e) => e.do === "start_turn" || e.do === "clear_session" || e.do === "resume_recovery");
              assert.deepEqual(started, [], `${stage}:${wait ?? "-"} ${p.kind} ${first.type} → ${second.type}`);
              tried++;
            }
          }
        }
      }
    }
  }
  assert.ok(tried > 10_000);
});

test("起動したときの確かめで送信待ちを聞いている間は、自分で送った作業が終わっても、予約の用意に入らない。答えると入る", () => {
  const asking = state([reserved()], {}, { phase: turn(), gates: { ...initialRunState().gates, restart: { interrupted: false, queued: true } } });
  const after = run(asking, [ended()]);
  assert.deepEqual([kinds(after.effects), at(after.s)], [["refresh_usage"], "waiting:-"]);
  assert.deepEqual(kinds(run(after.s, [{ type: "answer_restart", action: "send", agents: [], workflows: [] }]).effects), ["run_reserved"]);
});
