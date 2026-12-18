// ロックが変わったタスクの要約を送り直す: chat の作業中・回答待ち・送信待ち・親子が変わる知らせのあと、作業を頼まれたチャットのあるタスクのロックを
// 求め直し、前に知らせたものと違うタスクだけ SSE の tasks を出す（画面は一覧と開いている 1 件を取り直す）。タスクの知らせ tasks が出たタスクは、
// 画面が取り直すので覚えだけ合わせる。続けて届く知らせは 1 回にまとめる（bus は同期で呼ぶので、出したところの処理が終わってから求める）
import type { BusEvent } from "@shared/foundation/contract";
import type { TaskLock } from "@shared/tasks/lock";
import type { Log } from "@/foundation/core/kernel";
import type { TaskRow } from "./db/tasks";

/** ロックが変わりうる chat の知らせ（作業中と送信待ちは chat_live、回答待ちは approval・approval_resolved、親子・ゴミ箱は chat・chat_deleted） */
const LOCK_EVENTS: ReadonlySet<BusEvent["type"]> = new Set<BusEvent["type"]>(["chat_live", "approval", "approval_resolved", "chat", "chat_deleted"]);

export interface TaskLockWatchDeps {
  subscribe(fn: (event: BusEvent) => void): () => void;
  publish(event: BusEvent): void;
  /** 作業を頼まれたチャットのあるタスク（全プロジェクト。青の状態のタスクだけなので少ない） */
  rowsWithWorker(): TaskRow[];
  lockOf(row: TaskRow): TaskLock | null;
  log: Pick<Log, "warn">;
}

/** 知らせたロック（比べるのは形を並べた文字） */
interface Seen {
  projectId: number;
  number: number;
  key: string;
}

/** 見張りを始める（返した関数で止める） */
export function watchTaskLocks(d: TaskLockWatchDeps): () => void {
  // 知らせたロック（タスクの ID ごと。ロックしていないタスクは入れない）
  let seen = new Map<number, Seen>();
  // まとめているあいだに tasks で知らせたタスク（「プロジェクト:番号」。番号のない知らせは「プロジェクト」でその全部）
  const fetched = new Set<string>();
  let scheduled = false;
  let publishing = false;
  let stopped = false;
  const flush = () => {
    scheduled = false;
    const quiet = new Set(fetched);
    fetched.clear();
    if (stopped) return;
    try {
      const next = new Map<number, Seen>();
      for (const row of d.rowsWithWorker()) {
        const lock = d.lockOf(row);
        if (lock) next.set(row.id, { projectId: row.project_id, number: row.number, key: JSON.stringify(lock) });
      }
      const changed = [...next].filter(([id, now]) => seen.get(id)?.key !== now.key).map(([, now]) => now);
      for (const [id, was] of seen) if (!next.has(id)) changed.push(was);
      seen = next;
      // 自分で出した tasks は、覚えを合わせる知らせとして受け直さない
      publishing = true;
      try {
        for (const c of changed) {
          if (!quiet.has(`${c.projectId}`) && !quiet.has(`${c.projectId}:${c.number}`)) d.publish({ type: "tasks", project_id: c.projectId, number: c.number });
        }
      } finally {
        publishing = false;
      }
    } catch (err) {
      d.log.warn("タスクのロックを求め直せませんでした", err);
    }
  };
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(flush);
  };
  const unsubscribe = d.subscribe((event) => {
    if (publishing) return;
    if (event.type === "tasks") {
      fetched.add(event.number === null ? `${event.project_id}` : `${event.project_id}:${event.number}`);
      schedule();
    } else if (LOCK_EVENTS.has(event.type)) schedule();
  });
  return () => {
    stopped = true;
    unsubscribe();
  };
}
