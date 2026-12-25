// ロックに使う事実のうち、送信待ちにあるいまの依頼の見方（runner は偽物。ロックの決まりは lockModel.test.ts、ルートでの動きは routes.locks.test.ts）
import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_QUEUE_STATE } from "@shared/chat/chatLive";
import { newReservation, type MoveReservation } from "@shared/chat/reservation";
import type { QueuedMessage } from "@shared/chat/types";
import { createTaskLocks, type TaskLockDeps } from "./locks";
import { taskRequestMeta } from "./requestMark";
import { makeTaskRow } from "./testing";

const PLACE = { to: { kind: "main", branch: null, base: null, path: null, label: "本体" }, from: null, carry: false, new_chat: false, move_only: false } as const;
const TASK = makeTaskRow(1, { worker_chat_id: 9, request_number: 3 });

test("頼み直す前の依頼を一度も送っていないか: 送信待ちになければ送っていない。残っていれば送るが、取りやめている途中の予約はもう送らない。頼み直したときに待っていなければ、送ってある", () => {
  const gate = taskRequestMeta({ project_id: 1, task_id: 1, task_number: 1, request_number: 3, state: "implementing", records_workplace: false, reserved: null });
  const neverSent = (rows: Partial<MoveReservation>[], waited = true) => {
    const messages = rows.map((move) => ({ id: "r1", text: "続けて", gate, move: { ...newReservation(PLACE), ...move } }) as unknown as QueuedMessage);
    const runner = { isBusy: () => true, queueState: () => ({ ...EMPTY_QUEUE_STATE, messages }) } as unknown as TaskLockDeps["runner"];
    return createTaskLocks({ chats: {} as never, runner, approvals: {} as never }).neverSent(TASK, waited);
  };
  assert.deepEqual([neverSent([]), neverSent([{ wait: "stopped" }]), neverSent([{ wait: "cancelling" }]), neverSent([], false)], [true, false, true, false]);
});
