// タスクのコアのテストの補助: タスクの行と、bus につなぐ見張り（rowWatch.ts）を動かす偽の bus
import { onTestFinished } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import type { TaskRow } from "./db/tasks";

const AT = "2026-12-01T00:00:00.000Z";

/** タスクの行（番号は ID と同じ・実装中・作業を頼まれたチャットなし） */
export const makeTaskRow = (id: number, patch: Partial<TaskRow> = {}): TaskRow => ({
  id,
  project_id: 1,
  number: id,
  folder: `000${id}_見張り`,
  state: "implementing",
  cancel_reason: null,
  impl_workplace_kind: null,
  impl_worktree_path: null,
  state_changed_at: AT,
  worker_chat_id: null,
  worker_chat_at: null,
  last_request_number: 0,
  request_number: null,
  cleanup_notice_at: null,
  cleanup_notice_chat_id: null,
  waits_ended_at: null,
  created_at: AT,
  updated_at: AT,
  ...patch,
});

/** 見張りをつなぐ偽の bus（send は知らせを流すだけ・emit は見張りがまとめて求めるところまで待つ） */
export function watchBus(start: (bus: { subscribe(fn: (e: BusEvent) => void): () => void; send(e: BusEvent): void }) => () => void) {
  const listeners = new Set<(e: BusEvent) => void>();
  const send = (e: BusEvent) => {
    for (const fn of listeners) fn(e);
  };
  onTestFinished(
    start({
      subscribe: (fn) => {
        listeners.add(fn);
        return () => void listeners.delete(fn);
      },
      send,
    }),
  );
  return {
    emit: async (e: BusEvent) => {
      send(e);
      // 見張りはマイクロタスクでまとめて求めるので、その後ろまで待つ
      await new Promise<void>((resolve) => queueMicrotask(resolve));
    },
  };
}
