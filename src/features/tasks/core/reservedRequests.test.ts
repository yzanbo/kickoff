// 予約して頼んだタスクの、前の作業を頼まれたチャットの自動の再開を保留にする決まり（同じタスクを 2 つのチャットが作業しないように）
import assert from "node:assert/strict";
import { test } from "vitest";
import { newReservation, type ReservedRow } from "@shared/chat/reservation";
import type { TaskRow } from "./db/tasks";
import { requestMetaOf } from "./requestMark";
import { createReservedRequests } from "./reservedRequests";
import type { StartedMove } from "./startMoves";

const TASK = { id: 5, number: 1, request_number: 3, state: "implementing" } as TaskRow;
const PLACE = { to: { kind: "main", branch: null, base: null, path: null, label: "本体" }, from: null, carry: false, new_chat: false, move_only: false } as const;

/** 前の担当 worker から、ほかのチャットへ頼み直した［続ける］の予約 */
function reservedRow(worker: number | null): ReservedRow {
  const cancel = worker === null ? null : { taskId: 5, number: 1, worker, workerAt: null, note: null, except: 9 };
  const started = { row: TASK, request: 3, undo: {}, cancel } as unknown as StartedMove;
  return { id: "r1", text: "続けて", gate: requestMetaOf({ id: 1 }, "continue", started, null), move: newReservation(PLACE) } as unknown as ReservedRow;
}

test("自動の再開の保留: 予約中のタスクの前の担当と、その子孫だけ。担当が変わらない予約・古くなった予約では保留にしない", () => {
  const holds = (worker: number | null, current: Partial<TaskRow>, upward: number[]) => {
    const runner = { allReservations: () => [{ chatId: 9, row: reservedRow(worker) }] } as never;
    return createReservedRequests({ runner, taskOf: () => ({ ...TASK, ...current }) }).holdsResume(upward.map((id) => ({ id })));
  };
  assert.equal(holds(7, {}, [7]), true);
  assert.equal(holds(7, {}, [8, 7]), true);
  assert.equal(holds(7, {}, [8]), false);
  assert.equal(holds(null, {}, [7]), false);
  assert.equal(holds(7, { request_number: 4 }, [7]), false);
});
