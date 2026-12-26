// 作業場所を移してから送る予約の、順番と段階の決まり（純粋）: 用意に入る・移り終えたと書く・作業の終わりに待つ理由を付け外しする。
// 予約の出来事（始める・やめる・用意が終わった）は reservationEvents.ts、行の形は @shared/chat/reservation
import { isMoveRow, isUnplaced, reservedRowOf, type MoveReservation, type ReservedRow } from "@shared/chat/reservation";
import type { Outbox } from "@shared/chat/outbox";
import type { ChatRunState, Effect, TurnKind, TurnOutcome } from "./types";

/** 移り終わるまで、新しいチャットでできないことを断る文（動かすと、用意の済んでいない本体で作業が始まる） */
export const UNPLACED_NOTE = "このチャットの作業場所を用意しています。移り終わってから行ってください";

/** 新しいチャットの初めの作業場所へ、まだ移り終えていないか（この間は、どの指示・圧縮・消去も始めない） */
export const unplaced = (s: Pick<ChatRunState, "outbox">): boolean => isUnplaced(s.outbox.later);

/** 予約の行を書き換えた箱（その行がなければ同じ箱） */
export function patchRow(box: Outbox, id: string, patch: Partial<MoveReservation>): Outbox {
  if (!box.later.some((m) => m.id === id && isMoveRow(m))) return box;
  return { ...box, later: box.later.map((m) => (m.id === id && isMoveRow(m) ? { ...m, move: { ...m.move, ...patch } } : m)) };
}

export const patchReserved = (s: ChatRunState, id: string, patch: Partial<MoveReservation>): ChatRunState => ({ ...s, outbox: patchRow(s.outbox, id, patch) });

/** 移り終えた予約の箱（移すだけの予約なら、行を消す。用意に入った行は先頭なので、後ろの線は 1 つずつ上がる） */
export function markMoved(box: Outbox, id: string): Outbox {
  const row = box.later.find((m) => m.id === id);
  if (!row || !isMoveRow(row)) return box;
  if (!row.move.move_only) return patchRow(box, id, { stage: "moved", wait: null, error: null, fix: null, work: null });
  const later = box.later.filter((m) => m !== row);
  return { ...box, later, stops: later.length === 0 ? [] : box.stops.map((k) => Math.max(0, k - 1)), paused: box.paused && later.length > 0 };
}

/** 用意に入る（順番が来た・［移って始める］）。段階は、用意に入るのと同じ保存で書く（途中で終了しても、始めていたことが分かるように） */
export function beginReserved(s: ChatRunState, row: ReservedRow, effects: Effect[]): ChatRunState {
  effects.push({ do: "run_reserved", item: row });
  return {
    ...patchReserved(s, row.id, { stage: "making" }),
    phase: { kind: "preparing", why: "reserved_move", stopRequested: false },
    gates: { ...s.gates, trust: false, workplace: false, note: false },
  };
}

/** 予約した作業場所を用意していて、まだ取りやめられるか（会話を写し始めたら戻せない） */
export const makingReserved = ({ phase }: ChatRunState): boolean => phase.kind === "preparing" && phase.why === "reserved_move" && !phase.locked;

/**
 * 作業が終わったときの、順番を待つ予約の待つ理由: 途中で止まった・失敗したら動かさない（移すかは人が選ぶ）。次の指示の作業が最後まで終わったら、また順番どおりに動く。
 * 圧縮とその前後の指示の作業では外さない（頼んだ作業は、まだ済んでいない）
 */
export function reservedOnEnd(s: ChatRunState, status: TurnOutcome["status"], turn: TurnKind | null): ChatRunState {
  const row = reservedRowOf(s.outbox.later);
  if (!row || row.move.stage !== "waiting") return s;
  if (status !== "completed") return row.move.wait === null ? patchReserved(s, row.id, { wait: "stopped" }) : s;
  return row.move.wait === "stopped" && turn === "message" ? patchReserved(s, row.id, { wait: null, error: null, start_pressed: false }) : s;
}
