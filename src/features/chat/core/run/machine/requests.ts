// 利用者・API の出来事（送る・送信待ちの操作・すぐ送る・書き直し・圧縮・消去）の決まり（純粋。step.ts から呼ぶ）
import { addAction, addLater, mergeLater, newMessage, reserve, reserveRow, setStops, takeLater } from "@shared/chat/outbox";
import { applyQueueCommand, crossesReserved, isQueueReject, type QueueCommand } from "@shared/chat/queueCommand";
import { isClearCommand, isGatedMessage, queueActionOf } from "@shared/chat/queueActions";
import { isMoveRow, reservedRowOf, type ReservedRow } from "@shared/chat/reservation";
import type { QueueAction, QueuedMessage } from "@shared/chat/types";
import { WORKPLACE_HELD_NOTE } from "@shared/foundation/workplaceHold";
import { answerRestartQueue, deliverNow, NO_SESSION, pumpLater, resetHandoffQueue, startCompact, startItem, heldByTrust, heldByWorkplace } from "./outbox";
import { UNPLACED_NOTE, unplaced } from "./reservation";
import { cancelReserved } from "./reservationEvents";
import { chained, providerHandoffAllows, holdOf, isBusy, isSwitching, queuePaused, waitingEdit } from "./state";
import type { ChatRunState, Effect, Env, Lane, RunEvent } from "./types";

/** 断る（step は状態を変えずに返す） */
function reject(s: ChatRunState, effects: Effect[], status: 400 | 404 | 409, message: string): ChatRunState {
  effects.push({ do: "reject", status, message });
  return s;
}

const MISSING = "待ちの指示が見つかりません";
const HANDOFF_PENDING = "AI の引き継ぎを確認するまで送信できません";
const BUSY = "作業中のチャットは送信できません。終わってから（または中断してから）行ってください";
const SWITCHING = "AI の切り替え中は指示を送れません。切り替え後に送ってください";
const TELLING = "圧縮のあとで順に伝えている途中です。少し待ってからやり直してください";

/**
 * 預かりの行を外す・書き直すのを、いまの作業に足している途中なので断るか（足している途中に預かりを変えると、別の指示を飛ばしうる）。
 * 書き直している行の書き直しは通す（保存すると書き直し中の印が外れて送る順が来る）
 */
function changesNowWhileTelling(s: ChatRunState, cmd: QueueCommand): boolean {
  const { phase, outbox, editing } = s;
  if (phase.kind !== "turn" || phase.telling === null) return false;
  const held = (id: string) => outbox.now.some((m) => m.id === id);
  if (cmd.op === "remove") return cmd.ids.some(held);
  return cmd.op === "edit" && held(cmd.id) && !editing.now.includes(cmd.id);
}

/**
 * 作業場所の片付け中なので断るか。作業中なら断らない（終わりに送る）が、片付けがこのチャットの作業場所を移している間（会話を写している準備）は断る:
 * その準備は済んでも次を送らないので、預かると、片付けのあとも動き出さないまま残る
 */
const refusedByCleanup = (s: ChatRunState, env: Env): boolean => (!isBusy(s) || (s.phase.kind === "preparing" && s.phase.why === "move_workplace")) && env.workplaceHeld();

/** いまのやり取りが終わったら、すぐ行う（送信待ちのいちばん上に入れる。@shared/chat/outbox の reserve） */
const reserveAction = (s: ChatRunState, action: QueueAction, env: Env): ChatRunState => ({ ...s, outbox: reserve(s.outbox, action, env) });

/** 送る（when: idle = 作業中なら 409・now = 作業中なら止めずに伝える・later = 作業中なら送信待ちへ。自動の再開は止まった作業の一続きの作業を引き継ぐ） */
export function sendOf(s: ChatRunState, e: Extract<RunEvent, { type: "send" }>, env: Env, effects: Effect[]): ChatRunState {
  const { text, options, attachments, marks, gate, chain } = e.message;
  const item = chained(newMessage(env, text, options, attachments, marks, gate), chain ?? null);
  // 作業場所の片付け中に始まる指示: Kickoff が中から送るものは、断ると消えるので送信待ちに留める（人が送ったものは断る）
  const cleaning = refusedByCleanup(s, env);
  const held = e.keepWhenHeld && cleaning ? heldByWorkplace(s, env) : null;
  if (held) {
    effects.push({ do: "reply", result: "queued", id: item.id });
    return { ...held, outbox: addLater(held.outbox, item) };
  }
  const mustQueue = Boolean(e.hold) || (Boolean(e.queueBehindExisting) && s.outbox.later.length > 0);
  if (cleaning && (e.when !== "later" || !mustQueue)) return reject(s, effects, 409, WORKPLACE_HELD_NOTE);
  if (unplaced(s) && (!isBusy(s) || e.when === "later")) {
    if (isClearCommand(text, attachments)) return reject(s, effects, 409, UNPLACED_NOTE);
    effects.push({ do: "reply", result: "queued", id: item.id });
    return { ...s, outbox: addLater(s.outbox, item) };
  }
  if (e.fromUser && !isClearCommand(text, attachments) && env.noteWait() !== null) return waitForNote(s, item, e.when, env, effects);
  if (e.when === "now") return sendNow(s, item, env, effects, true);
  if (e.when === "idle" || (!mustQueue && !isBusy(s))) return sendIdle(s, item, env, effects, true);
  // 送信待ちに入れる /clear は、文の指示ではなくコンテキスト消去の行にする（順が来たら消去する）
  if (isClearCommand(text, attachments)) {
    const outbox = addAction(s.outbox, "clear", null, env)!;
    effects.push({ do: "reply", result: "queued", id: outbox.later.at(-1)!.id });
    return { ...s, outbox };
  }
  const outbox = addLater(s.outbox, item);
  effects.push({ do: "reply", result: "queued", id: item.id });
  return { ...s, outbox };
}

/**
 * ノートの準備を待つ間に人が送った指示を、送り方に関係なく送信待ちの後ろに入れる。待たなくても断るものは、先に断る
 * （AI の切り替え中に送信待ちが増えると、切り替えが失敗する = idle.ts の watchQueue）。作業していなければ、送ろうとして留めた印を付ける
 */
function waitForNote(s: ChatRunState, item: QueuedMessage, when: "idle" | "now" | "later", env: Env, effects: Effect[]): ChatRunState {
  if (when === "now" && isSwitching(s.phase)) return reject(s, effects, 409, SWITCHING);
  if (when === "idle" && isBusy(s)) return reject(s, effects, 409, BUSY);
  if (!isBusy(s) && !providerHandoffAllows(env.providerHandoff)) return reject(s, effects, 409, HANDOFF_PENDING);
  effects.push({ do: "reply", result: "queued", id: item.id });
  s = { ...s, outbox: addLater(s.outbox, item) };
  return isBusy(s) ? s : pumpLater(s, env, effects);
}

/**
 * 作業していないときに送る（作業中・作業場所の片付け中なら 409。チャット欄の /clear は送らずにコンテキストを消去し、送信待ちの次を送る）。
 * プロジェクトの信頼で始められなければ、送信待ちの後ろに入れる（信頼したら送る。信頼の確かめが出る前に送ったもの・AI が作ったチャット・自動の送信）
 */
function sendIdle(s: ChatRunState, item: QueuedMessage, env: Env, effects: Effect[], fresh = false): ChatRunState {
  if (isBusy(s)) return reject(s, effects, 409, BUSY);
  if (env.workplaceHeld()) return reject(s, effects, 409, WORKPLACE_HELD_NOTE);
  if (!providerHandoffAllows(env.providerHandoff)) return reject(s, effects, 409, HANDOFF_PENDING);
  s = resetHandoffQueue(s, env);
  const clear = isClearCommand(item.text, item.attachments);
  const held = clear ? null : heldByTrust(s, env, effects);
  if (held) {
    effects.push({ do: "reply", result: "queued", id: item.id });
    return { ...held, outbox: addLater(held.outbox, item) };
  }
  effects.push({ do: "reply", result: "sent", id: null });
  if (!clear) return startItem(s, item, "user", effects, fresh);
  s = clearIdle(s, env, effects);
  return pumpLater(s, { ...env, hasSession: false }, effects);
}

/**
 * 止めずに伝える: 作業していなければすぐ送る。作業中の /clear は終わったらすぐ消去する予約。ほかは預かりの後ろに足し、足す関数が開いていれば
 * いまの作業に足す（足せなければ預かる）。預かる理由があるか足す関数がまだないなら預かったと答える（足す関数ができたら足し、作業の終わりには送信待ちより先に送る）
 */
function sendNow(s: ChatRunState, item: QueuedMessage, env: Env, effects: Effect[], fresh = false): ChatRunState {
  if (!isBusy(s)) return sendIdle(s, item, env, effects, fresh);
  if (isSwitching(s.phase)) return reject(s, effects, 409, SWITCHING);
  if (isClearCommand(item.text, item.attachments)) {
    effects.push({ do: "reply", result: "queued", id: null });
    return reserveAction(s, "clear", env);
  }
  // 足す関数が開いていれば足した結果を待って答える。預かる理由があるか、足す関数がまだない（送る準備の間・足す関数ができる前）なら、出す箱の now に入れた時点で預かったと答える
  // （送った欄を待たせない。足す関数ができたら足し、作業が終わったら新しい作業として送る）
  const open = s.phase.kind === "turn" && s.phase.tell === "open" && holdOf(s) === null;
  effects.push({ do: "reply", result: open ? "pending" : "held", id: item.id });
  return { ...s, outbox: { ...s.outbox, now: [...s.outbox.now, item] } };
}

/**
 * 列を変える。並び・線を変えて、作業が終わって先頭の上の線で待っていたのにその線がなくなったら次を送る。自動で送るに戻したら、起動したときの確かめにも
 * 答えたことにし、Kickoff の門も外して次を送る。預かりの行を書き直したら、書き直し中の印も外して送る順が来ていれば送る。
 * 預かりの行を外す・書き直すのは、いまの作業に足している途中なら 409（列にない・書き直せないの答えが先）
 */
export function queueOf(s: ChatRunState, cmd: QueueCommand, env: Env, effects: Effect[]): ChatRunState {
  const before = s.outbox;
  const reserved = reservedRowOf(before.later);
  if (reserved && (cmd.op === "clear" || (cmd.op === "remove" && cmd.ids.includes(reserved.id)))) return removeWithReserved(s, reserved, cmd, env, effects);
  if (cmd.op === "set_paused") {
    s = answerRestartQueue(s);
    const gate = s.gates.recovery;
    if (!cmd.paused && gate?.holds) s = { ...s, gates: { ...s.gates, recovery: { ...gate, holds: false } } };
  }
  const outbox = applyQueueCommand(s.outbox, cmd, env);
  if (isQueueReject(outbox)) return reject(s, effects, outbox.reject, outbox.message);
  if (changesNowWhileTelling(s, cmd)) return reject(s, effects, 409, TELLING);
  s = { ...s, outbox };
  if (cmd.op === "remove" || cmd.op === "clear") {
    // 消した行のうち照らし合わせの印のあるものは、印を登録した機能に知らせる（タスクのいまの依頼を消したら、ロックを外すため）
    const removed = before.later.filter((m) => isGatedMessage(m) && !outbox.later.some((x) => x.id === m.id));
    if (removed.length > 0) effects.push({ do: "queue_removed", items: removed });
  }
  if (cmd.op === "move" || cmd.op === "set_stops" || cmd.op === "stop_after" || cmd.op === "remove" || cmd.op === "clear") {
    const stopOpened = before.stops[0] === 0 && outbox.stops[0] !== 0;
    return stopOpened && !queuePaused(s) && !isBusy(s) ? pumpLater(s, env, effects) : s;
  }
  if (cmd.op === "set_paused") return !outbox.paused && !isBusy(s) ? pumpLater(s, env, effects) : s;
  if (cmd.op === "edit" && (before.now.some((m) => m.id === cmd.id) || s.editing.now.includes(cmd.id))) return editingOf(s, "now", [], env, effects);
  return s;
}

/** 消す行に予約があれば、予約は［やめる］と同じに外し、ほかの行だけを消す（作りかけの片付けと、タスクの戻しを飛ばさない） */
function removeWithReserved(s: ChatRunState, reserved: ReservedRow, cmd: Extract<QueueCommand, { op: "remove" | "clear" }>, env: Env, effects: Effect[]): ChatRunState {
  const ids = (cmd.op === "clear" ? s.outbox.later.map((m) => m.id) : cmd.ids).filter((id) => id !== reserved.id);
  if (ids.length > 0) s = queueOf(s, { op: "remove", ids }, env, effects);
  return cancelReserved(s, reserved.id, effects);
}

/**
 * 画面で書き直している行を丸ごと置き換える（空なら外す。その列にない行・圧縮後指示は数えない。預かりの吹き出しから書き直している行は、
 * 送信待ちのいちばん上へ移っても = parkNow、同じ行として数え続ける）。外れて送る順が来ていれば送る
 */
export function editingOf(s: ChatRunState, lane: Lane, ids: string[], env: Env, effects: Effect[]): ChatRunState {
  const rows = lane === "now" ? [...s.outbox.now, ...s.outbox.later] : s.outbox.later;
  const editing = ids.filter((id) => rows.some((m) => m.id === id && !m.post_compact));
  const wasWaiting = waitingEdit(s);
  s = { ...s, editing: { ...s.editing, [lane]: editing } };
  effects.push({ do: "edit_timer", lane, on: editing.length > 0 });
  // 預かり: 作業していなければ 1 件目から新しい作業として送る（作業していないのに残っている圧縮後指示は、次に送る指示と一緒に伝えるので送らない）。
  // 作業中なら、いまの作業に足せるものを足す（step の終わりの pumpNow）
  const head = s.outbox.now[0];
  if (lane === "now" && head && !head.post_compact) return isBusy(s) || s.outbox.now.some((m) => editing.includes(m.id)) ? s : deliverNow(s, env, effects);
  return wasWaiting && !isBusy(s) ? pumpLater(s, env, effects) : s;
}

/** すぐ送る（1 件・まとめて・順に）。引き継ぎを確かめるまで・AI の交代の準備中・作業場所の片付け中は 409 */
export function queueSendOf(s: ChatRunState, e: Extract<RunEvent, { type: "queue_send" }>, env: Env, effects: Effect[]): ChatRunState {
  if (!providerHandoffAllows(env.providerHandoff) || isSwitching(s.phase)) return reject(s, effects, 409, HANDOFF_PENDING);
  if (refusedByCleanup(s, env)) return reject(s, effects, 409, WORKPLACE_HELD_NOTE);
  if (e.mode === "in_order") {
    // 止めている・「ここまで」の印があっても順に送るよう、印を外して自動で送るに戻す
    if (s.outbox.later.length === 0) return reject(s, effects, 409, "送信待ちの指示がありません");
    return queueOf({ ...s, outbox: setStops(s.outbox, []) }, { op: "set_paused", paused: false }, env, effects);
  }
  s = resetHandoffQueue(s, env);
  if (unplaced(s) && !(e.mode === "now" && e.id === s.outbox.later[0].id)) {
    // 移り終えたら順に送るので、並びは変えない
    effects.push({ do: "reply", result: "queued", id: null });
    return s;
  }
  if (e.mode === "now") return sendQueuedNow(s, e.id, env, effects);
  if ((e.ids === undefined && s.outbox.later.some(isMoveRow)) || crossesReserved(s.outbox.later, e.ids)) {
    return reject(s, effects, 409, "作業場所を移す予約をまたいで、まとめて送ることはできません（移る前と移ったあとで、動く場所が違うため）");
  }
  if (e.ids === undefined && s.outbox.later.some(isGatedMessage)) {
    return reject(s, effects, 409, "タスクの依頼などの独立した指示が含まれるため、まとめて 1 件で送れません");
  }
  // すべて送るのは、起動したときの確かめにも答えたことにする（選んだものだけなら、残りはまだ決めていない）
  if (!e.ids) s = answerRestartQueue(s);
  const merged = mergeLater(s.outbox, e.ids);
  if (!merged) return e.ids ? reject(s, effects, 404, MISSING) : reject(s, effects, 409, "送信待ちの指示がありません");
  return sendQueuedNow({ ...s, outbox: merged.box }, merged.merged.id, env, effects);
}

/**
 * 待ちの 1 件をすぐ送る。作業中なら止めずに伝える（足せなければ預かる）。圧縮・消去の行ならすぐ行う（作業中なら、いまのやり取りが終わったらすぐ行うよう、
 * いちばん上へ。作業していなくて会話がなければ 409 で列に残す）。消去はその場で済むので、済んだら送信待ちの次を送る。
 * 作業していなくてプロジェクトの信頼で始められなければ 409（列に残す。信頼したら順に送る）
 */
function sendQueuedNow(s: ChatRunState, id: string, env: Env, effects: Effect[]): ChatRunState {
  const found = s.outbox.later.find((m) => m.id === id);
  if (!found) return reject(s, effects, 404, MISSING);
  if (found.move) return reject(s, effects, 409, "作業場所を移す予約は、「移って始める」から始めてください");
  const hold = isBusy(s) ? null : env.trustHold();
  if (hold) return reject(s, effects, 409, hold.message);
  const action = queueActionOf(found);
  if (action && !providerHandoffAllows(env.providerHandoff, found)) return reject(s, effects, 409, "AI の引き継ぎが終わるまで、この操作はできません");
  if (action && !isBusy(s) && !env.hasSession) return reject(s, effects, 409, NO_SESSION[action]);
  // 印のある独立行（タスクの依頼など）は作業中［すぐ送る］でも途中差し込み（tell）せず送信待ち先頭へ予約し、作業後に送る
  if (isGatedMessage(found) && isBusy(s)) {
    effects.push({ do: "reply", result: "queued", id: found.id });
    return { ...s, outbox: reserveRow(s.outbox, id)! };
  }
  s = { ...s, outbox: takeLater(s.outbox, id)!.box };
  if (action === "compact") return compactOf(s, env, effects);
  if (action === "clear") return isBusy(s) ? reserveAction(s, "clear", env) : pumpLater(clearIdle(s, env, effects), { ...env, hasSession: false }, effects);
  const next = isGatedMessage(found) ? sendIdle(s, found, env, effects) : sendNow(s, found, env, effects);
  // すぐ始めたなら、発言を記録するまで保存した箱に残す
  return !isBusy(s) && isBusy(next) ? { ...next, sending: { item: found, from: "picked" } } : next;
}

/**
 * 会話を圧縮する。作業中なら、圧縮前指示をいまの作業に足せれば足し（作業が最後まで終わったら圧縮する）、足せなければ予約にする。
 * 作業していなければ、圧縮前指示があれば先にその指示を送り、なければすぐ圧縮する（まだ会話がなければ 409）
 */
export function compactOf(s: ChatRunState, env: Env, effects: Effect[]): ChatRunState {
  if (unplaced(s)) return reject(s, effects, 409, UNPLACED_NOTE);
  if (env.providerHandoff !== null) return reject(s, effects, 409, "AI の引き継ぎが終わるまで圧縮できません");
  const p = s.phase;
  if (p.kind === "turn" && p.tell === "open" && env.hasSession && env.preCompact && !env.preCompactSent && !p.compaction.afterTurn && holdOf(s) === null) {
    effects.push({ do: "tell_pre_compact", text: env.preCompact });
    return s;
  }
  if (refusedByCleanup(s, env)) return reject(s, effects, 409, WORKPLACE_HELD_NOTE);
  if (isBusy(s)) return reserveAction(s, "compact", env);
  if (!env.hasSession) return reject(s, effects, 409, NO_SESSION.compact);
  const hold = env.trustHold();
  if (hold) return reject(s, effects, 409, hold.message);
  return startCompact(s, env, null, effects);
}

/** 作業中に足した圧縮前指示の結果（足せたら圧縮が終わるまで「いま」を預かり、作業が最後まで終わったら手で頼んだ圧縮として圧縮する。足せなければ予約） */
export function preCompactToldOf(s: ChatRunState, ok: boolean, env: Env): ChatRunState {
  const p = s.phase;
  if (!ok || p.kind !== "turn") return reserveAction(s, "compact", env);
  return { ...s, phase: { ...p, compaction: { ...p.compaction, awaiting: true, afterTurn: true } } };
}

/** コンテキストを消去する（作業中なら、いまのやり取りが終わったらすぐ消去する予約。pump なら、消したあと送信待ちの次を送る） */
export function clearOf(s: ChatRunState, env: Env, effects: Effect[], pump: boolean): ChatRunState {
  if (unplaced(s)) return reject(s, effects, 409, UNPLACED_NOTE);
  if (refusedByCleanup(s, env)) return reject(s, effects, 409, WORKPLACE_HELD_NOTE);
  if (isBusy(s)) return reserveAction(s, "clear", env);
  s = clearIdle(s, env, effects);
  return pump && !effects.some((e) => e.do === "reject") ? pumpLater(s, { ...env, hasSession: false }, effects) : s;
}

/** 作業していないときにコンテキストを消去する（作業場所の片付け中・引き継ぎが終わるまで・まだ会話がなければ 409） */
function clearIdle(s: ChatRunState, env: Env, effects: Effect[]): ChatRunState {
  if (env.workplaceHeld()) return reject(s, effects, 409, WORKPLACE_HELD_NOTE);
  if (env.providerHandoff !== null) return reject(s, effects, 409, "AI の引き継ぎが終わるまでコンテキストを消去できません");
  if (!env.hasSession) return reject(s, effects, 409, NO_SESSION.clear);
  effects.push({ do: "clear_session" });
  return s;
}
