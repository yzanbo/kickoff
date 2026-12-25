// タスクの行の見張りの骨組み（ロックと片付けの知らせ lockWatch.ts・チャットに添える進み progressWatch.ts）: bus の知らせのあと、見張るタスクのうち
// 知らせの来たチャットが関わるもの・行が変わったもの・tasks の知らせが出たもの・初めて見るものだけ様子を求め直し、前と違うものだけを渡す。
// 見張るタスクは、青のまま置いたタスクと開かずに置いた片付けの知らせで年単位にたまるので、チャットが動くたびに全部を求め直さない。
// 1 つのタスクの様子を求められなくても、ほかのタスクの変化は渡し、そのタスクは次の回に求め直す。
// 続けて届く知らせは 1 回にまとめる（bus は同期で呼ぶので、出したところの処理が終わってから求める）
import type { BusEvent } from "@shared/foundation/contract";
import type { Log } from "@/foundation/core/kernel";
import type { TaskRow } from "./db/tasks";

/** 様子を求めた結果 */
export interface RowLook {
  /** 様子を並べた文字（比べるだけなので形は問わない。何もなければ null） */
  key: string | null;
  /** 様子を決めるのに見たチャット。このどれかの知らせが来たとき（と、どれかの子になったチャット・このタスクにつながったチャットの知らせ）だけ求め直す */
  chats: readonly number[];
}

/** 様子の変わったタスク（was の null は初めて見た、now の null は見張りから外れた） */
export interface RowChange<L extends RowLook> {
  projectId: number;
  number: number;
  was: L | null;
  now: L | null;
  /** まとめているあいだに、このタスクの tasks の知らせが出ている（画面は一覧を取り直す） */
  announced: boolean;
}

/** 知らせの来たチャット（chat の知らせは、つながったタスクも。どちらもそのタスクの様子を変えうる） */
export interface Touched {
  chats: Set<number>;
  /** 「プロジェクト:番号」 */
  tasks: Set<string>;
}

export interface RowWatchDeps<L extends RowLook> {
  subscribe(fn: (event: BusEvent) => void): () => void;
  /** 見張るタスク（全プロジェクト。行を読むだけで、様子は求めない） */
  rows(): TaskRow[];
  /** 行のうち、様子を決める項目（変わっていれば、知らせがなくても求め直す） */
  rowKeyOf(row: TaskRow): string;
  lookOf(row: TaskRow): L;
  /** 知らせが、見張っているタスクの様子を変えうるチャットを指すとき、そのチャットを touched に足す（関係のない知らせなら false） */
  touch(touched: Touched, event: BusEvent): boolean;
  /** 様子の変わったタスク（この中で出した知らせは受け直さない） */
  changed(changes: readonly RowChange<L>[]): void;
  /** 始めるときに様子を覚える（前の様子が要る見張り。changed は呼ばない） */
  prime?: boolean;
  log: Pick<Log, "warn">;
  /** 求め直せなかったときの記録の文 */
  failure: string;
}

/** チャットが変わった・消えた知らせのチャットを touched に足す（どの見張りでも見る） */
export function touchChat(touched: Touched, event: BusEvent): boolean {
  switch (event.type) {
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

/** 覚えている様子 */
interface Seen<L> {
  projectId: number;
  number: number;
  rowKey: string;
  look: L;
  chats: ReadonlySet<number>;
}

/** 見張りを始める（返した関数で止める） */
export function watchRows<L extends RowLook>(d: RowWatchDeps<L>): () => void {
  // 見張っているタスクの様子（タスクの ID ごと。何もないタスクも、見たチャットを覚えるために入れる）
  let seen = new Map<number, Seen<L>>();
  // まとめているあいだに tasks で知らせたタスク（「プロジェクト:番号」。番号のない知らせは「プロジェクト」でその全部）
  const fetched = new Set<string>();
  let touched: Touched = { chats: new Set(), tasks: new Set() };
  let scheduled = false;
  let telling = false;
  let stopped = false;
  // 様子を求められなかったタスク（ID。前の様子を持ったまま、次の回に求め直す。続けて失敗しても記録は初めの 1 回だけ）
  const failed = new Set<number>();
  /** 様子を求める（求められなければ null。前に付けたチャットが分かるよう、前の様子は呼ぶ側が残す） */
  const looked = (row: TaskRow, rowKey: string): Seen<L> | null => {
    try {
      const look = d.lookOf(row);
      failed.delete(row.id);
      return { projectId: row.project_id, number: row.number, rowKey, look, chats: new Set(look.chats) };
    } catch (err) {
      if (!failed.has(row.id)) d.log.warn(d.failure, err);
      failed.add(row.id);
      return null;
    }
  };
  const flush = () => {
    scheduled = false;
    if (stopped) return;
    try {
      // 行を読めなければ、溜めた知らせを残したまま次の回に求め直す
      const rows = d.rows();
      const quiet = new Set(fetched);
      fetched.clear();
      const now = touched;
      touched = { chats: new Set(), tasks: new Set() };
      const announced = (projectId: number, number: number) => quiet.has(`${projectId}`) || quiet.has(`${projectId}:${number}`);
      const next = new Map<number, Seen<L>>();
      const changes: RowChange<L>[] = [];
      const compare = (was: Seen<L> | undefined, current: Seen<L> | undefined) => {
        const task = current ?? was;
        if (!task || (was?.look.key ?? null) === (current?.look.key ?? null)) return;
        const { projectId, number } = task;
        changes.push({ projectId, number, was: was?.look ?? null, now: current?.look ?? null, announced: announced(projectId, number) });
      };
      for (const row of rows) {
        const was = seen.get(row.id);
        const rowKey = d.rowKeyOf(row);
        const stale =
          was === undefined ||
          failed.has(row.id) ||
          was.rowKey !== rowKey ||
          announced(row.project_id, row.number) ||
          now.tasks.has(`${row.project_id}:${row.number}`) ||
          [...now.chats].some((id) => was.chats.has(id));
        const current = stale ? (looked(row, rowKey) ?? was) : was;
        if (!current) continue;
        next.set(row.id, current);
        compare(was, current);
      }
      for (const [id, was] of seen) if (!next.has(id)) compare(was, undefined);
      const alive = new Set(rows.map((row) => row.id));
      for (const id of failed) if (!alive.has(id)) failed.delete(id);
      seen = next;
      if (changes.length === 0) return;
      // 自分で出した知らせは、覚えを合わせる知らせとして受け直さない
      telling = true;
      try {
        d.changed(changes);
      } finally {
        telling = false;
      }
    } catch (err) {
      d.log.warn(d.failure, err);
    }
  };
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(flush);
  };
  if (d.prime) {
    try {
      for (const row of d.rows()) {
        const first = looked(row, d.rowKeyOf(row));
        if (first) seen.set(row.id, first);
      }
    } catch (err) {
      d.log.warn(d.failure, err);
    }
  }
  const unsubscribe = d.subscribe((event) => {
    if (telling) return;
    if (event.type === "tasks") {
      fetched.add(event.number === null ? `${event.project_id}` : `${event.project_id}:${event.number}`);
      schedule();
    } else if (d.touch(touched, event)) schedule();
  });
  return () => {
    stopped = true;
    unsubscribe();
  };
}
