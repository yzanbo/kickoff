// 作業場所を移す予約の行の計算（純粋）: 並べ替えで追い越される指示・予約の後ろの指示か・［やり直す］で送る移す先
import { applyQueueCommand, isQueueReject, type QueueCommand } from "@shared/chat/queueCommand";
import { isMakingMove, reservedRowOf, type MoveReservation, type ReservedRow, type ReserveMoveBody, type ReserveTarget } from "@shared/chat/reservation";
import type { QueuedMessage } from "@shared/chat/types";
import type { QueueView } from "@/features/queue/ui/queueController";

/** 先回りは挟む行を作らないので、行の ID と時刻は使わない */
const NO_ENV = { now: "", newId: () => "" };

/** 並べ替えると、予約が追い越す指示の数（その指示は、移った先で動くことになる。並べ替えでない・予約がなければ 0） */
export function overtakenBy({ messages, stops, paused }: QueueView, command: QueueCommand): number {
  if (command.op !== "move") return 0;
  const row = reservedRowOf(messages);
  if (!row) return 0;
  const next = applyQueueCommand({ now: [], later: messages, stops, paused }, command, NO_ENV);
  if (isQueueReject(next)) return 0;
  const aheadOf = (list: readonly QueuedMessage[]) => list.slice(0, list.findIndex((m) => m.id === row.id)).map((m) => m.id);
  const left = new Set(aheadOf(next.later));
  return aheadOf(messages).filter((id) => !left.has(id)).length;
}

/** いま送ると、移る前の場所で動く指示か（移り終えていない予約の後ろに並んでいる。用意の途中と新しいチャットでは、移り終わってから送られるので含めない） */
export function sentBeforeMove(messages: readonly QueuedMessage[], ids: readonly string[]): boolean {
  const row = reservedRowOf(messages);
  if (!row || row.move.new_chat || row.move.stage === "moved" || isMakingMove(row.move)) return false;
  const at = messages.indexOf(row);
  return messages.some((m, i) => i > at && ids.includes(m.id));
}

/** 予約を先に動かすとき、追い越される指示の数 */
export const aheadOfRow = (messages: readonly QueuedMessage[], row: Pick<ReservedRow, "id">): number => Math.max(0, messages.findIndex((m) => m.id === row.id));

/** いまの予約と同じ移す先（読めない予約なら null） */
export function targetOf({ to }: MoveReservation): ReserveTarget | null {
  if (to.kind === "main") return { kind: "main" };
  if (to.kind === "existing") return to.path === null ? null : { kind: "existing", path: to.path };
  return to.branch === null ? null : { kind: "new", branch: to.branch, base: to.base };
}

/** ［やり直す］で送る形（変更を持っていけるのは、新しいワークツリーのときだけ） */
export const retryBody = (to: ReserveTarget, carry: boolean): ReserveMoveBody => ({ to, carry: carry && to.kind === "new" });
