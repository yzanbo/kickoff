// チャットに添える進み: 作業を頼まれたチャットと、その先祖（子チャットの行が見えない一覧で、代わりに出す）に付ける値を決める。
// チャットへ添える所（chats.ts）と、変わったら知らせ直す見張り（progressWatch.ts）が同じ答えを使う
import type { ChatTaskProgress } from "@shared/chat/chatProgress";
import type { Chat } from "@shared/chat/types";
import { progressNameOf, showsProgressBar } from "@shared/tasks/steps";
import type { Log } from "@/foundation/core/kernel";
import type { TaskRow } from "./db/tasks";
import { progressCountsOf } from "./progressCounts";
import type { TaskService } from "./service";

export interface TaskProgress {
  counts: Omit<ChatTaskProgress, "depth">;
  /** 付けるチャット（作業を頼まれたチャット・親・親の親…の順。並びの番号が深さ） */
  path: readonly number[];
}

export interface ChatProgressDeps {
  service: Pick<TaskService, "steps" | "reviews">;
  chatOf(id: number): Chat | undefined;
  /** そのチャット自身から、親・親の親…の順 */
  upward(chat: Chat): Iterable<Chat>;
  /** チャットがいまつながるタスクの ID */
  taskIdOf(chat: Chat): number | null;
  log: Pick<Log, "warn">;
}

export function createChatProgress(d: ChatProgressDeps) {
  /**
   * タスクの進みと付けるチャット（出さなければ null）。行だけで分かる条件を先に見る（チャットを配るたびに呼ぶので、割合を出さないタスクでは DB を読まない）。
   * つないでいないチャットも作業を頼まれたチャットになれるので、そのチャットがこのタスクにつながっているかも見る
   */
  const progressOf = (t: TaskRow): TaskProgress | null => {
    if (t.worker_chat_id === null || !showsProgressBar(t.state)) return null;
    const { steps, reviews } = d.service;
    const counts = progressCountsOf(t.state, {
      list: () => steps.countOf(t.id),
      viewpoints: () => reviews.viewpoints.countOf(t.id),
      fixTargets: () => reviews.fixRecords.countsOf(t.id, t.state),
    });
    if (!counts || counts.total === 0) return null;
    const name = progressNameOf(t.state, counts.list);
    const worker = d.chatOf(t.worker_chat_id);
    if (name === null || !worker || worker.project_id !== t.project_id || d.taskIdOf(worker) !== t.id) return null;
    return { counts: { checked: counts.checked, total: counts.total, name, worker_chat_id: worker.id }, path: [...d.upward(worker)].map((c) => c.id) };
  };
  return {
    progressOf,
    /** そのタスクのチャットに添える進みを引く関数（進みを読めなくても、番号と状態のバッジまで消さない） */
    attachOf(t: TaskRow): (chatId: number) => ChatTaskProgress | null {
      let found: TaskProgress | null = null;
      try {
        found = progressOf(t);
      } catch (err) {
        d.log.warn("チャットに添える進みを読めませんでした", err);
      }
      return (chatId) => {
        const depth = found ? found.path.indexOf(chatId) : -1;
        return found && depth >= 0 ? { ...found.counts, depth } : null;
      };
    },
  };
}
