// ロック・止まり方・片付けの知らせが変わったタスクの要約を送り直す: chat の作業中・回答待ち・送信待ち・再開の待ち・親子・アーカイブが変わる知らせのあと、見張るタスク（作業を
// 頼まれたチャットか片付けの知らせのあるタスク）のうち、知らせの来たチャットが関わるもの・行が変わったもの・tasks の知らせが出たもの・初めて見るものだけ
// 様子（ロックと止まり方と、知らせの戻す先のロック・つないだチャットの作業中）を求め直し、前に知らせたものと違うタスクだけ SSE の tasks を出す（画面は一覧と開いている
// 1 件を取り直す）。見張るタスクは、青のまま置いたタスクと開かずに置いた片付けの知らせで年単位にたまるので、チャットが動くたびに全部を求め直さない。
// タスクの知らせ tasks が出たタスクは、画面が取り直すので覚えだけ合わせる。続けて届く知らせは 1 回にまとめる（bus は同期で呼ぶので、出したところの処理が
// 終わってから求める）
import type { BusEvent } from "@shared/foundation/contract";
import type { Log } from "@/foundation/core/kernel";
import type { TaskRow } from "./db/tasks";

/** 様子を求めたときに見たもの */
export interface TaskGlance {
  /** 知らせに出す様子（ロックと片付けの知らせ。比べるだけなので形は問わない。どちらもなければ null） */
  glance: object | null;
  /**
   * 様子を決めるのに見たチャット（作業を頼まれたチャット・片付けの知らせのチャットとその子孫・つないだチャット）。このどれかの知らせが来たとき
   * （と、どれかの子になったチャット・このタスクにつながったチャットの知らせ）だけ求め直す
   */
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

/** 覚えている様子 */
interface Seen {
  projectId: number;
  number: number;
  /** 求めたときの行のうち、様子を決める項目（変わっていれば、知らせがなくても求め直す） */
  rowKey: string;
  /** 知らせた様子（形を並べた文字。ロックも片付けの知らせもなければ null） */
  key: string | null;
  chats: ReadonlySet<number>;
}

/** 行のうち、ロックと片付けの知らせを決める項目（状態・作業を頼まれたチャットといまの依頼・片付けの知らせ・ノートのチャットを探すフォルダ） */
const rowKeyOf = (row: TaskRow): string =>
  JSON.stringify([row.state, row.worker_chat_id, row.request_number, row.cleanup_notice_at, row.cleanup_notice_chat_id, row.folder]);

/** 知らせの来たチャット（chat の知らせは、親と、つながったタスクも。どちらもそのタスクの様子を変えうる） */
interface Touched {
  chats: Set<number>;
  /** 「プロジェクト:番号」 */
  tasks: Set<string>;
}

/** 知らせが、見張っているタスクの様子を変えうるチャットを指すとき、そのチャットを touched に足す（関係のない知らせなら何もしない） */
function touch(touched: Touched, event: BusEvent): boolean {
  switch (event.type) {
    case "chat_live":
    case "approval_resolved":
      touched.chats.add(event.chat_id);
      return true;
    case "approval":
      touched.chats.add(event.approval.chat_id);
      return true;
    case "chat_deleted":
      touched.chats.add(event.id);
      return true;
    case "chat": {
      // 新しい子チャット・付け替えた子チャットは親で、新しくつながったチャット（フォルダの中のノートのチャットなど）はつながったタスクで見つける
      const { id, parent_chat_id, project_id, task } = event.chat;
      touched.chats.add(id);
      if (parent_chat_id !== null) touched.chats.add(parent_chat_id);
      if (task) touched.tasks.add(`${project_id}:${task.number}`);
      return true;
    }
    default:
      return false;
  }
}

/** 見張りを始める（返した関数で止める） */
export function watchTaskLocks(d: TaskLockWatchDeps): () => void {
  // 見張っているタスクの様子（タスクの ID ごと。ロックも片付けの知らせもないタスクも、見たチャットを覚えるために入れる）
  let seen = new Map<number, Seen>();
  // まとめているあいだに tasks で知らせたタスク（「プロジェクト:番号」。番号のない知らせは「プロジェクト」でその全部）
  const fetched = new Set<string>();
  let touched: Touched = { chats: new Set(), tasks: new Set() };
  let scheduled = false;
  let publishing = false;
  let stopped = false;
  const glanced = (row: TaskRow, rowKey: string): Seen => {
    const { glance, chats } = d.glanceOf(row);
    return { projectId: row.project_id, number: row.number, rowKey, key: glance === null ? null : JSON.stringify(glance), chats: new Set(chats) };
  };
  const flush = () => {
    scheduled = false;
    const quiet = new Set(fetched);
    fetched.clear();
    const now = touched;
    touched = { chats: new Set(), tasks: new Set() };
    if (stopped) return;
    try {
      const next = new Map<number, Seen>();
      const changed: Seen[] = [];
      for (const row of d.watchedRows()) {
        const was = seen.get(row.id);
        const rowKey = rowKeyOf(row);
        const task = `${row.project_id}:${row.number}`;
        const stale =
          was === undefined ||
          was.rowKey !== rowKey ||
          quiet.has(`${row.project_id}`) ||
          quiet.has(task) ||
          now.tasks.has(task) ||
          [...now.chats].some((id) => was.chats.has(id));
        const current = stale ? glanced(row, rowKey) : was;
        next.set(row.id, current);
        if ((was?.key ?? null) !== current.key) changed.push(current);
      }
      for (const [id, was] of seen) if (!next.has(id) && was.key !== null) changed.push(was);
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
      d.log.warn("タスクのロックと片付けの知らせを求め直せませんでした", err);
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
    } else if (touch(touched, event)) schedule();
  });
  return () => {
    stopped = true;
    unsubscribe();
  };
}
