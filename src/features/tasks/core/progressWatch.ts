// チャットに添える進みが変わったら、付けるチャットだけを知らせ直す見張り。ステップ・観点・指摘・作業を頼まれたチャットを書く所は多く、どれも tasks の知らせは
// 出すがチャットは知らせ直さないので、書く所ごとに足さずにここで 1 か所にまとめる。付けていたチャット（親から外した・頼み直した前のチャットとその先祖）も
// 知らせ直して、前の行の色を消す。どのタスクを求め直すか・知らせのまとめ方は rowWatch.ts
import type { BusEvent } from "@shared/foundation/contract";
import type { Log } from "@/foundation/core/kernel";
import type { TaskProgress } from "./chatProgress";
import type { TaskRow } from "./db/tasks";
import { touchChat, watchRows, type RowLook } from "./rowWatch";

export interface TaskProgressWatchDeps {
  subscribe(fn: (event: BusEvent) => void): () => void;
  /** 作業を頼まれたチャットのあるタスク（全プロジェクト） */
  rows(): TaskRow[];
  progressOf(row: TaskRow): TaskProgress | null;
  republish(chatIds: readonly number[]): void;
  log: Pick<Log, "warn">;
}

interface ProgressLook extends RowLook {
  path: readonly number[];
}

/** 見張りを始める（返した関数で止める） */
export const watchTaskProgress = (d: TaskProgressWatchDeps): (() => void) =>
  watchRows<ProgressLook>({
    subscribe: d.subscribe,
    rows: d.rows,
    // フォルダは、ノートの場所でつながるチャットのタスクを決める
    rowKeyOf: (row) => JSON.stringify([row.state, row.worker_chat_id, row.folder]),
    lookOf: (row) => {
      const found = d.progressOf(row);
      const path = found?.path ?? [];
      // まだ付けられない（つながっていないなど）ときも、つながったら求め直せるよう、作業を頼まれたチャットは見たことにする
      return { key: found && JSON.stringify(found), path, chats: path.length > 0 || row.worker_chat_id === null ? path : [row.worker_chat_id] };
    },
    touch: touchChat,
    changed: (changes) => d.republish([...new Set(changes.flatMap((c) => [...(c.was?.path ?? []), ...(c.now?.path ?? [])]))]),
    // 起動してすぐ子チャットを親から外したときも、付けていた前の親が分かるように
    prime: true,
    log: d.log,
    failure: "チャットに添える進みを求め直せませんでした",
  });
