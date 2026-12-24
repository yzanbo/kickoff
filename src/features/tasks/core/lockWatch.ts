// ロック・止まり方・片付けの知らせが変わったタスクの要約を送り直す: chat の作業中・回答待ち・送信待ち・再開の待ち・親子・アーカイブが変わる知らせのあと、
// 見張るタスク（作業を頼まれたチャットか片付けの知らせのあるタスク）の様子（ロックと止まり方と、知らせの戻す先のロック・つないだチャットの作業中）を求め直し、
// 前に知らせたものと違うタスクだけ SSE の tasks を出す（画面は一覧と開いている 1 件を取り直す）。タスクの知らせ tasks が出たタスクは、画面が取り直すので
// 覚えだけ合わせる。どのタスクを求め直すか・知らせのまとめ方は rowWatch.ts
import type { BusEvent } from "@shared/foundation/contract";
import type { Log } from "@/foundation/core/kernel";
import type { TaskRow } from "./db/tasks";
import { touchChat, watchRows, type Touched } from "./rowWatch";

/** 様子を求めたときに見たもの */
export interface TaskGlance {
  /** 知らせに出す様子（ロックと片付けの知らせ。比べるだけなので形は問わない。どちらもなければ null） */
  glance: object | null;
  /** 様子を決めるのに見たチャット（作業を頼まれたチャット・片付けの知らせのチャットとその子孫・つないだチャット） */
  chats: readonly number[];
}

export interface TaskLockWatchDeps {
  subscribe(fn: (event: BusEvent) => void): () => void;
  publish(event: BusEvent): void;
  /** 見張るタスク（作業を頼まれたチャットか片付けの知らせのあるタスク。全プロジェクト。行を読むだけで、様子は求めない） */
  watchedRows(): TaskRow[];
  glanceOf(row: TaskRow): TaskGlance;
  log: Pick<Log, "warn">;
}

/** 行のうち、ロックと片付けの知らせを決める項目（状態・作業を頼まれたチャットといまの依頼・片付けの知らせ・ノートのチャットを探すフォルダ） */
const rowKeyOf = (row: TaskRow): string =>
  JSON.stringify([row.state, row.worker_chat_id, row.request_number, row.cleanup_notice_at, row.cleanup_notice_chat_id, row.folder]);

/** チャットの変化のほか、作業中・回答待ちの変化でも求め直す */
function touch(touched: Touched, event: BusEvent): boolean {
  switch (event.type) {
    case "chat_live":
    case "approval_resolved":
      touched.chats.add(event.chat_id);
      return true;
    case "approval":
      touched.chats.add(event.approval.chat_id);
      return true;
    default:
      return touchChat(touched, event);
  }
}

/** 見張りを始める（返した関数で止める） */
export const watchTaskLocks = (d: TaskLockWatchDeps): (() => void) =>
  watchRows({
    subscribe: d.subscribe,
    rows: d.watchedRows,
    rowKeyOf,
    lookOf: (row) => {
      const { glance, chats } = d.glanceOf(row);
      return { key: glance === null ? null : JSON.stringify(glance), chats };
    },
    touch,
    changed: (changes) => {
      for (const c of changes) if (!c.announced) d.publish({ type: "tasks", project_id: c.projectId, number: c.number });
    },
    log: d.log,
    failure: "タスクのロックと片付けの知らせを求め直せませんでした",
  });
