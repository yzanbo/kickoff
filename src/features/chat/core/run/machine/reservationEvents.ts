// 作業場所を移してから送る予約の出来事（純粋。step.ts から呼ぶ）: 置く・始める・やめる・用意の進みと終わり・頼む文を送れなかった
import { addLater, dropReserved, moveReservedTop } from "@shared/chat/outbox";
import { isMoveRow, reservedRowOf, type MoveReservation, type ReservedRow, type StatusBefore } from "@shared/chat/reservation";
import { WORKPLACE_HELD_NOTE } from "@shared/foundation/workplaceHold";
import { answerRestartQueue, deliverNext, heldByNote, parkNow, pumpLater } from "./outbox";
import { recoveryStep } from "./recovery";
import { beginReserved, makingReserved, markMoved, patchReserved } from "./reservation";
import { putBack } from "./sending";
import { isBusy, providerHandoffAllows } from "./state";
import type { ChatRunState, Effect, Env, ReservedGone, RunEvent } from "./types";

export type ReservedEventType = "reserve" | "reserved_start" | "reserved_cancel" | "reserved_progress" | "reserved_locked" | "reserved_moved" | "reserved_ended" | "reserved_cleaned" | "reserved_stale" | "reserved_trust" | "reserved_unsent" | "reserved_misplaced" | "reserved_dropped";
type ReservedEvent = Extract<RunEvent, { type: ReservedEventType }>;

const HELD_BEHIND = "予約をやめたので、その後ろの指示は送らずに止めています（移ったあとの作業を前提にしていることがあるため）";
const MISSING = "予約が見つかりません（もう済んだか、取りやめました）";
const CANCELLING = "予約を取りやめているところです";

function reject(s: ChatRunState, effects: Effect[], status: 404 | 409, message: string): ChatRunState {
  effects.push({ do: "reject", status, message });
  return s;
}

const idle = (s: ChatRunState): ChatRunState => ({ ...s, phase: { kind: "idle" } });

/** 作業していないなら、預かりを予約のすぐ後ろへ移す（預かりに残すと、次に送った別の指示に混ざって、頼む文を追い越す） */
const parked = (s: ChatRunState): ChatRunState => (isBusy(s) ? s : { ...s, outbox: parkNow(s.outbox) });

export function reservedStep(s: ChatRunState, e: ReservedEvent, env: Env, effects: Effect[]): ChatRunState {
  switch (e.type) {
    case "reserve": {
      if (reservedRowOf(s.outbox.later) || (s.sending && isMoveRow(s.sending.item))) return reject(s, effects, 409, "このチャットには、作業場所を移す予約がもうあります。済むのを待つか、やめてから予約してください");
      const next = { ...s, outbox: addLater(s.outbox, e.item) };
      return isBusy(next) ? next : pumpLater(next, env, effects);
    }
    case "reserved_start":
      return startOf(s, e, env, effects);
    case "reserved_cancel":
      return cancelReserved(s, e.id, effects, e.leave);
    case "reserved_progress":
      return patchReserved(s, e.id, e.patch);
    case "reserved_locked":
      return makingReserved(s) && s.phase.kind === "preparing" ? { ...s, phase: { ...s.phase, locked: true } } : s;
    case "reserved_moved":
      return { ...s, outbox: markMoved(s.outbox, e.id) };
    case "reserved_ended":
      return endedOf(s, e, env, effects);
    case "reserved_cleaned": {
      const row = rowOf(s, e.id);
      if (row?.move.wait !== "cancelling") return s;
      if (e.error !== null) return patchReserved(s, e.id, { wait: "failed", error: e.error, cleanup_failed: true });
      return e.notice === null ? removed(s, row, "cancelled", effects) : stale(s, row, e.notice, effects);
    }
    case "reserved_stale":
      return outdated(s, e, effects);
    case "reserved_trust": {
      const row = reservedRowOf(s.outbox.later);
      if (row?.move.stage !== "moved" || isBusy(s)) return s;
      if (row.move.wait === "unsent" && row.move.untrusted) s = patchReserved(s, row.id, { wait: null, error: null, untrusted: false });
      return parked(pumpLater(s, env, effects));
    }
    case "reserved_unsent": {
      const back = returned(s);
      return back ? parked(patchReserved(back.s, back.row.id, { wait: "unsent", error: e.error })) : idle(s);
    }
    case "reserved_misplaced": {
      const back = returned(s);
      return back ? failed(back.s, back.row, e, effects) : idle(s);
    }
    case "reserved_dropped": {
      const back = returned(s);
      return back ? stale(back.s, back.row, e.notice, effects) : idle(s);
    }
  }
}

function rowOf(s: ChatRunState, id: string): ReservedRow | null {
  const row = reservedRowOf(s.outbox.later);
  return row?.id === id ? row : null;
}

/** 送る準備をしていた予約の行を、先頭へ戻す（予約の行を送っていなければ null） */
function returned(s: ChatRunState): { s: ChatRunState; row: ReservedRow } | null {
  const { sending } = s;
  if (!sending || !isMoveRow(sending.item)) return null;
  return { s: { ...idle(s), sending: null, outbox: putBack(s.outbox, sending) }, row: sending.item };
}

/** ［移って始める］［やり直す］［送る］: 止まっている理由（一時停止・線・起動したときの確かめ）を飛ばして、予約だけを始める（残りの指示の止まり方は変えない） */
function startOf(s: ChatRunState, e: Extract<ReservedEvent, { type: "reserved_start" }>, env: Env, effects: Effect[]): ChatRunState {
  const row = rowOf(s, e.id);
  if (!row) return reject(s, effects, 404, MISSING);
  if (row.move.wait === "cancelling") return reject(s, effects, 409, CANCELLING);
  if (isBusy(s)) return reject(s, effects, 409, "作業中のチャットでは始められません。終わってから（または中断してから）行ってください");
  if (env.workplaceHeld()) return reject(s, effects, 409, WORKPLACE_HELD_NOTE);
  if (!providerHandoffAllows(env.providerHandoff)) return reject(s, effects, 409, "AI の引き継ぎを確認するまで始められません");
  const ahead = s.outbox.later.indexOf(row);
  if (ahead > 0 && !e.confirmed) return reject(s, effects, 409, `予約より前にある ${ahead} 件の指示は、移った先で動くことになります。確かめてから始めてください`);
  restoreStatus(row, effects);
  s = { ...s, outbox: moveReservedTop(s.outbox, row.id) };
  // 起動したときの「止まった作業を続けるか」は取り下げる（残すと、準備を待つ間に［続ける］が先に、移る前の場所で始まる）。送信待ちを送るかは、聞いたままにする
  s = recoveryStep(s, { type: "forget_interrupted" }, env, effects);
  if (row.move.stage === "moved") return parked(pumpLater(patchReserved(s, row.id, { wait: null, error: null, untrusted: false }), env, effects));
  // 自分で移すことを選んだので、止まった作業の再開はやめる（準備を待つ間に残すと、再開が始まる・再開をやめる答えで予約まで止まる）。待つ理由が付くので、下で消す前に行う
  s = recoveryStep(s, { type: "forget_recovery" }, env, effects);
  // 作りかけ（work）は、用意に入ってから片付ける
  s = patchReserved(s, row.id, { ...e.change, stage: "waiting", wait: null, error: null, fix: null, before: null, cleanup_failed: false, start_pressed: true });
  // 準備を待つなら、押したことを残す（済んだときに、一時停止などを見ずに始める。outbox.ts の pumpLater）
  return heldByNote(s, env) ?? beginReserved(s, rowOf(s, row.id)!, effects);
}

/**
 * ［やめる］［送らずに外す］・送信待ちから消した・用意の途中の停止。用意の途中なら止める合図を出し、済んだら消す。作りかけが残っていれば、片付けてから消す。
 * 会話を写し始めたあと・送っているところなら断る（戻せない）。leave = 片付けられなかった作りかけを、残したまま外すときに会話へ残す文
 */
export function cancelReserved(s: ChatRunState, id: string, effects: Effect[], leave?: string): ChatRunState {
  if (s.sending?.item.id === id) return reject(s, effects, 409, "移り終わって送るところなので、やめられません");
  const row = rowOf(s, id);
  if (!row) return reject(s, effects, 404, MISSING);
  if (row.move.wait === "cancelling") return reject(s, effects, 409, CANCELLING);
  if (s.phase.kind === "preparing" && s.phase.why === "reserved_move") {
    if (s.phase.locked) return reject(s, effects, 409, "もう移り始めているので、やめられません（移り終わったら、送らずに外せます）");
    effects.push({ do: "abort_reserved" });
    return patchReserved({ ...s, phase: { ...s.phase, stopRequested: true } }, id, { wait: "cancelling" });
  }
  if (row.move.stage === "moved" || row.move.work === null) return removed(s, row, "cancelled", effects);
  if (leave !== undefined && row.move.cleanup_failed) {
    effects.push({ do: "record", kind: "notice", message: leave, leftover: true });
    return removed(s, row, "cancelled", effects, leave);
  }
  return cleaning(s, row, null, effects);
}

/** 作りかけを片付けてから、行を消す。片付けられなければ「失敗した」で残す（やめた予約なので、別の作業の終わりや、起動したときの確かめの答えでは進めない） */
function cleaning(s: ChatRunState, row: ReservedRow, notice: string | null, effects: Effect[]): ChatRunState {
  effects.push({ do: "clean_reserved", item: row, notice });
  return patchReserved(s, row.id, { wait: "cancelling" });
}

/**
 * 順番や人の答えを待っている間に、頼んだときの依頼でなくなった（ほかで状態を移した・頼み直した）。用意の途中・送っているところ・取りやめている途中なら何もしない
 * （用意と送るのは、送る直前の照らし合わせが外す）。片付けに失敗した予約も、人の答えを待つ（印を登録した機能は変わるたびに呼ぶので、片付けをまた始めると、失敗のたびに繰り返す）
 */
function outdated(s: ChatRunState, { id, notice }: Extract<ReservedEvent, { type: "reserved_stale" }>, effects: Effect[]): ChatRunState {
  const row = rowOf(s, id);
  if (!row || row.move.wait === "cancelling" || row.move.cleanup_failed || (s.phase.kind === "preparing" && s.phase.why === "reserved_move")) return s;
  return row.move.stage === "moved" || row.move.work === null ? stale(s, row, notice, effects) : cleaning(s, row, notice, effects);
}

/** 用意に失敗したときに付けたチャットの印を戻す（印を付けたときの理由を渡し、間に別の作業が終わっていれば戻さない） */
function restoreStatus({ move }: ReservedRow, effects: Effect[]): void {
  if (move.before) effects.push({ do: "restore_status", before: move.before, error: move.marked_error ?? move.error });
}

/** 予約を外し、後ろの指示を止める（用意の間の預かりも、先に後ろへ移す） */
function removed(s: ChatRunState, row: ReservedRow, why: ReservedGone["why"], effects: Effect[], leftover: string | null = null): ChatRunState {
  s = parked(s);
  const { box, held } = dropReserved(s.outbox, row.id);
  restoreStatus(row, effects);
  effects.push({ do: "reserved_gone", gone: { item: row, why, moved: row.move.stage === "moved", leftover } });
  if (held) effects.push({ do: "record", kind: "notice", message: HELD_BEHIND });
  s = { ...s, outbox: box };
  // 止めたので、起動したときの確かめで「送る」を聞くものはもうない
  return box.paused || box.stops[0] === 0 ? answerRestartQueue(s) : s;
}

function stale(s: ChatRunState, row: ReservedRow, notice: string, effects: Effect[]): ChatRunState {
  effects.push({ do: "record", kind: "notice", message: notice });
  return removed(s, row, "stale", effects);
}

function failed(s: ChatRunState, row: ReservedRow, { error, fix, before }: { error: string; fix: MoveReservation["fix"]; before: StatusBefore }, effects: Effect[]): ChatRunState {
  effects.push({ do: "reserved_failed", message: error });
  // 預かりは、行が先頭に固定されている間に後ろへ移す（順番待ちに戻してからだと、預かりが前に入る）
  return patchReserved(parked(idle(s)), row.id, { stage: "waiting", wait: "failed", error, fix, before, marked_error: error });
}

/** 用意が終わった（移り終えた・失敗した・取りやめた・依頼が古かった） */
function endedOf(s: ChatRunState, { id, end }: Extract<ReservedEvent, { type: "reserved_ended" }>, env: Env, effects: Effect[]): ChatRunState {
  const { phase } = s;
  if (phase.kind !== "preparing" || phase.why !== "reserved_move") return s;
  s = idle(s);
  const row = rowOf(s, id);
  const halted = phase.stopRequested || (end.how === "moved" && end.closing);
  // 移すだけの予約は、移り終えたときに行を消してある
  if (!row) return halted ? s : deliverNext(s, env, effects);
  switch (end.how) {
    case "moved":
      return parked(halted ? patchReserved(s, id, { wait: "unsent" }) : pumpLater(s, env, effects));
    case "failed":
      return failed(s, row, end, effects);
    case "stale":
      return stale(s, row, end.notice, effects);
    case "cancelled":
      return end.error === null ? removed(s, row, "cancelled", effects) : patchReserved(parked(s), id, { stage: "waiting", wait: "failed", error: end.error, cleanup_failed: true });
  }
}
