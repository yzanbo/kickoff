// 知らせのあとにタスクの様子を求め直す見張り 2 つを組み立てる（ロックと片付けの知らせ lockWatch.ts・チャットに添える進み progressWatch.ts）
import type { Kernel } from "@/foundation/core/kernel";
import type { TaskChats } from "./chats";
import { createTaskGlance, type TaskGlanceDeps } from "./glance";
import { watchTaskLocks } from "./lockWatch";
import { watchTaskProgress } from "./progressWatch";
import type { TaskService } from "./service";

export interface TaskWatchesDeps extends Omit<TaskGlanceDeps, "service" | "chats"> {
  service: Pick<TaskService, "closingOf" | "tasks">;
  chats: Pick<TaskChats, "chatIdsOf" | "progressOf" | "republish">;
}

/** 見張りを始める（返した関数で止める） */
export function startTaskWatches(k: Pick<Kernel, "bus" | "log">, d: TaskWatchesDeps): () => void {
  const subscribe: Kernel["bus"]["subscribe"] = (fn) => k.bus.subscribe(fn);
  // 作業中・回答待ち・送信待ち・再開の待ちが変わって、ロック・止まり方・片付けの知らせのどれかが変わったタスクの要約を送り直す
  const stopLocks = watchTaskLocks({ subscribe, publish: (e) => k.bus.publish(e), watchedRows: () => d.service.tasks.watched(), glanceOf: createTaskGlance(d), log: k.log });
  const stopProgress = watchTaskProgress({ subscribe, rows: () => d.service.tasks.worked(), progressOf: d.chats.progressOf, republish: d.chats.republish, log: k.log });
  return () => {
    stopLocks();
    stopProgress();
  };
}
