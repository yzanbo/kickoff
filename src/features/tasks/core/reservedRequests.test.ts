// 予約して頼んだタスクの、前の作業を頼まれたチャットの自動の再開を保留にする決まり（同じタスクを 2 つのチャットが作業しないように）
import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { newReservation, type ReservedRow } from "@shared/chat/reservation";
import type { BusEvent } from "@shared/foundation/contract";
import type { TaskChatMove } from "@shared/tasks/startDraft";
import type { TaskRow } from "./db/tasks";
import { requestMetaOf } from "./requestMark";
import { createReservedRequests, watchReservedMoves } from "./reservedRequests";
import type { StartedMove } from "./startMoves";

const TASK = { id: 5, number: 1, request_number: 3, state: "implementing" } as TaskRow;
const PLACE = { to: { kind: "main", branch: null, base: null, path: null, label: "本体" }, from: null, carry: false, new_chat: false, move_only: false } as const;

/** 前の担当 worker から、ほかのチャットへ頼み直した［続ける］の予約 */
function reservedRow(worker: number | null): ReservedRow {
  const cancel = worker === null ? null : { taskId: 5, number: 1, worker, workerAt: null, note: null, except: 9 };
  const started = { row: TASK, request: 3, undo: {}, cancel } as unknown as StartedMove;
  return { id: "r1", text: "続けて", gate: requestMetaOf({ id: 1 }, "continue", started, null), move: newReservation(PLACE) } as unknown as ReservedRow;
}

test("自動の再開の保留: 予約を送るときに取り消す作業のあるチャットだけ。担当が変わらない予約では保留にしない。古くなった予約は、外れて取り消すまで保留にし、前の担当へ頼み直していれば保留にしない", () => {
  const holds = (worker: number | null, current: Partial<TaskRow>, chatId: number) => {
    const runner = { allReservations: () => [{ chatId: 9, row: reservedRow(worker) }] } as never;
    return createReservedRequests({ runner, taskOf: () => ({ ...TASK, ...current }), cancels: (plan, id) => plan.worker === id, warn: () => {} }).holdsResume(chatId);
  };
  assert.equal(holds(7, {}, 7), true);
  assert.equal(holds(7, {}, 8), false);
  assert.equal(holds(null, {}, 7), false);
  assert.equal(holds(7, { request_number: 4, worker_chat_id: null }, 7), true);
  assert.equal(holds(7, { request_number: 4, worker_chat_id: 7 }, 7), false);
});

test("頼み直している間は、古くなった予約を外さない。重なって頼んだら、最後の 1 つが終わってから外す。外すのに失敗しても、頼んだ結果はそのまま", async () => {
  const dropped: string[] = [];
  const warned: string[] = [];
  let broken = false;
  const runner = {
    allReservations: () => [{ chatId: 9, row: reservedRow(null) }],
    dropOutdated: (_chatId: number, rowId: string) => {
      if (broken) throw new Error("書けません");
      dropped.push(rowId);
    },
  } as never;
  const requests = createReservedRequests({ runner, taskOf: () => ({ ...TASK, request_number: 4 }), cancels: () => false, warn: (message) => void warned.push(message) });
  const asks = [Promise.withResolvers<string>(), Promise.withResolvers<string>()];
  const [first, second] = asks.map(({ promise }) => requests.whileAsking(TASK.id, () => promise));
  requests.dropOutdated();
  asks[0]?.resolve("1");
  await first;
  requests.dropOutdated();
  assert.deepEqual(dropped, []);
  asks[1]?.resolve("2");
  await second;
  assert.deepEqual(dropped, ["r1"]);
  broken = true;
  assert.deepEqual([await requests.whileAsking(TASK.id, async () => "送れた"), warned.length], ["送れた", 1]);
});

test("予約の用意で作業中に数えているだけかは、人の答えを待つ予約では false（作業中なのは、そのチャットのほかの指示）", () => {
  const preparing = (patch: Partial<ReservedRow["move"]>) => {
    const row = reservedRow(null);
    return createReservedRequests({ runner: { reservationOf: () => ({ ...row, move: { ...row.move, ...patch } }) } as never, taskOf: () => TASK, cancels: () => false, warn: () => {} }).preparing(9);
  };
  assert.deepEqual([preparing({ stage: "making" }), preparing({ stage: "made" }), preparing({ stage: "making", wait: "restarted" }), preparing({})], [true, true, false, false]);
});

test("予約の移す先の見張り: つないだチャットの移す先が変わったとき（予約した・移った）だけ、そのタスクを取り直させる", async () => {
  const listeners = new Set<(e: BusEvent) => void>();
  const published: BusEvent[] = [];
  let move: TaskChatMove | null = null;
  const stop = watchReservedMoves({
    subscribe: (fn) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    publish: (e) => void published.push(e),
    moveOf: () => move,
    taskOfChat: (id) => (id === 9 ? { project_id: 1, number: 4 } : null),
    reservedChatIds: () => [],
  });
  onTestFinished(stop);
  const live = async (chatId: number) => {
    const event = { type: "chat_live", project_id: 1, chat_id: chatId } as BusEvent;
    for (const fn of listeners) for (let i = 0; i < 2; i++) fn(event);
    // 見張りはマイクロタスクでまとめて見るので、その後ろまで待つ
    await new Promise<void>((resolve) => queueMicrotask(resolve));
    return published.splice(0);
  };
  const changed = [{ type: "tasks", project_id: 1, number: 4 }];
  assert.deepEqual(await live(9), []);
  move = { chat_id: 9, label: "新しいワークツリー（feat/a）", worktree_path: "/wt/feat-a" };
  // タスクにつながっていないチャットの予約では知らせない
  assert.deepEqual(await live(8), []);
  assert.deepEqual(await live(9), changed);
  assert.deepEqual(await live(9), []);
  move = null;
  assert.deepEqual(await live(9), changed);
});

test("予約の移す先の見張り: 起動する前からある予約を取りやめたときも、初めの知らせで取り直させる", async () => {
  let emit: (e: BusEvent) => void = () => undefined;
  const published: BusEvent[] = [];
  let move: TaskChatMove | null = { chat_id: 9, label: "本体", worktree_path: null };
  onTestFinished(
    watchReservedMoves({
      subscribe: (fn) => {
        emit = fn;
        return () => undefined;
      },
      publish: (e) => void published.push(e),
      moveOf: () => move,
      taskOfChat: () => ({ project_id: 1, number: 4 }),
      reservedChatIds: () => [9],
    }),
  );
  move = null;
  emit({ type: "chat_live", project_id: 1, chat_id: 9 } as BusEvent);
  await new Promise<void>((resolve) => queueMicrotask(resolve));
  assert.deepEqual(published, [{ type: "tasks", project_id: 1, number: 4 }]);
});
