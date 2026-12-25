// 作業場所を移してから送る予約のうち、タスクの依頼（頼むボタンの印のある行）: 頼んだことにして移すのを、送るときまで遅らせる分と、取りやめたら戻すもの。
// つなぎ替える・外す前に取りやめる・古くなったものを外す・予約の間、前の作業を頼まれたチャットの自動の再開を保留にする・1 件の画面に出す移す先
import type { Chat } from "@shared/chat/types";
import type { BusEvent } from "@shared/foundation/contract";
import { staleRequestNotice } from "@shared/tasks/requests";
import type { TaskChatMove } from "@shared/tasks/startDraft";
import type { ChatRunner } from "@/features/chat/core/index";
import type { TaskRow } from "./db/tasks";
import { isCurrentRequest, requestMarkOf, type TaskRequestMark } from "./requestMark";

export interface ReservedRequestDeps {
  runner: Pick<ChatRunner, "reservationOf" | "allReservations" | "cancelReservations" | "requireNoReservation" | "dropOutdated">;
  taskOf(taskId: number): TaskRow | undefined;
}

export type ReservedRequests = ReturnType<typeof createReservedRequests>;

export function createReservedRequests({ runner, taskOf }: ReservedRequestDeps) {
  const current = (mark: TaskRequestMark): boolean => isCurrentRequest(mark, taskOf(mark.task_id));
  /** chatIds のうち、which に当たるタスクの依頼の予約があるもの */
  const heldBy = (chatIds: readonly number[], which: (taskId: number) => boolean): number[] =>
    chatIds.filter((id) => {
      const row = runner.reservationOf(id);
      const mark = row ? requestMarkOf(row) : null;
      return mark !== null && which(mark.task_id);
    });

  return {
    /** which に当たるタスクの依頼の予約を取りやめ、片付けが済むのを待つ（取りやめられなければ 409）。担当を外してからだと、依頼の番号が変わって、タスクが作業中のまま残る */
    async cancelFor(chatIds: readonly number[], which: (taskId: number) => boolean): Promise<void> {
      const held = heldBy(chatIds, which);
      if (held.length > 0) await runner.cancelReservations(held);
    },
    /** そのタスクの依頼の予約をすべて取りやめる（消す・片付ける前に。頼んだチャットは送るときにつながるので、つないだチャットからは探せない）。取りやめたものがあれば true */
    async cancelOf(taskId: number): Promise<boolean> {
      const held = runner.allReservations().flatMap(({ chatId, row }) => (requestMarkOf(row)?.task_id === taskId ? [chatId] : []));
      if (held.length > 0) await runner.cancelReservations(held);
      return held.length > 0;
    },
    /** 予約した移動の用意（と片付け）で作業中に数えているだけか（AI の作業は動いていないので、取りやめれば空く） */
    preparing(chatId: number): boolean {
      const stage = runner.reservationOf(chatId)?.move.stage;
      return stage === "making" || stage === "made";
    },
    /** which に当たるタスクの依頼の予約が残っていれば 409（取りやめるのを待っている間に、また予約されたとき） */
    refuseFor(chatIds: readonly number[], which: (taskId: number) => boolean, action: string): void {
      for (const id of heldBy(chatIds, which)) runner.requireNoReservation(id, action);
    },
    /** 頼んだときの状態・番号でなくなった予約を外す（人・AI がほかで状態を移した・頼み直した・タスクを消した） */
    dropOutdated(): void {
      for (const { chatId, row } of runner.allReservations()) {
        const mark = requestMarkOf(row);
        if (mark && !current(mark)) runner.dropOutdated(chatId, row.id, staleRequestNotice(mark.task_number));
      }
    },
    /** 予約中のタスクの、前の作業を頼まれたチャットかその子孫か（upward = 自分から上への家系）。自動で再開すると、同じタスクを 2 つのチャットが作業する */
    holdsResume(upward: Iterable<Pick<Chat, "id">>): boolean {
      const replaced = new Set(
        runner.allReservations().flatMap(({ row }) => {
          const mark = requestMarkOf(row);
          return mark?.reserved?.cancel && current(mark) ? [mark.reserved.cancel.worker] : [];
        }),
      );
      if (replaced.size === 0) return false;
      for (const { id } of upward) if (replaced.has(id)) return true;
      return false;
    },
    /** そのチャットの、まだ移っていない予約の移す先（なければ null） */
    moveOf(chatId: number): TaskChatMove | null {
      const move = runner.reservationOf(chatId)?.move;
      return move && move.stage !== "moved" ? { chat_id: chatId, label: move.to.label, worktree_path: move.to.path } : null;
    },
  };
}

/** タスクが変わるたびに、古くなった予約を外す（続けて届く知らせは 1 回にまとめ、出したところの処理が終わってから見る。返した関数で止める） */
export function watchOutdatedRequests(d: { subscribe(fn: (event: BusEvent) => void): () => void; dropOutdated(): void; warn(message: string, err: unknown): void }): () => void {
  let scheduled = false;
  let stopped = false;
  const off = d.subscribe((event) => {
    if (event.type !== "tasks" || scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (stopped) return;
      try {
        d.dropOutdated();
      } catch (err) {
        d.warn("古くなった予約を外せませんでした", err);
      }
    });
  });
  return () => {
    stopped = true;
    off();
  };
}

export interface ReservedMoveWatchDeps {
  subscribe(fn: (event: BusEvent) => void): () => void;
  publish(event: BusEvent): void;
  moveOf(chatId: number): TaskChatMove | null;
  /** つながっているタスク（なければ null） */
  taskOfChat(chatId: number): Pick<TaskRow, "project_id" | "number"> | null;
}

/**
 * つないだチャットの予約の移す先が変わったら（予約した・移った・取りやめた）、1 件の画面に取り直させる。ロックの見張り（watchTaskLocks）は作業を頼まれたチャットの様子しか比べず、
 * 見出しのチップの予約などでは知らせが出ないので、頼む先の「予約の移動先」が移ったあとも残る。続けて届く知らせは 1 回にまとめる（返した関数で止める）
 */
export function watchReservedMoves(d: ReservedMoveWatchDeps): () => void {
  // 予約のあるチャットの、最後に見た移す先
  const seen = new Map<number, string>();
  const touched = new Set<number>();
  let stopped = false;
  const flush = () => {
    const chatIds = [...touched];
    touched.clear();
    if (stopped) return;
    for (const id of chatIds) {
      const move = d.moveOf(id);
      const key = move && JSON.stringify(move);
      if ((seen.get(id) ?? null) === key) continue;
      if (key === null) seen.delete(id);
      else seen.set(id, key);
      const task = d.taskOfChat(id);
      if (task) d.publish({ type: "tasks", project_id: task.project_id, number: task.number });
    }
  };
  const off = d.subscribe((event) => {
    if (event.type !== "chat_live") return;
    touched.add(event.chat_id);
    if (touched.size === 1) queueMicrotask(flush);
  });
  return () => {
    stopped = true;
    off();
  };
}
