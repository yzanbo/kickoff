// 知らせのあとにタスクの様子を求め直す見張りを組み立てる（ロックと片付けの知らせ lockWatch.ts・チャットに添える進み progressWatch.ts・作業場所を移す予約 reservedRequests.ts）
import type { Kernel } from "@/foundation/core/kernel";
import type { TaskChats } from "./chats";
import { createTaskGlance, type TaskGlanceDeps } from "./glance";
import { watchTaskLocks } from "./lockWatch";
import { watchTaskProgress } from "./progressWatch";
import { watchOutdatedRequests, watchReservedMoves, type ReservedMoveWatchDeps, type ReservedRequests } from "./reservedRequests";
import type { TaskService } from "./service";

export interface TaskWatchesDeps extends Omit<TaskGlanceDeps, "service" | "chats">, Pick<ReservedMoveWatchDeps, "reservedChatIds" | "taskOfChat"> {
  service: Pick<TaskService, "closingOf" | "tasks">;
  chats: Pick<TaskChats, "chatIdsOf" | "progressOf" | "republish">;
  reserved: Pick<ReservedRequests, "dropOutdated" | "moveOf">;
}

/** 見張りを始める（返した関数で止める） */
export function startTaskWatches(k: Pick<Kernel, "bus" | "log">, d: TaskWatchesDeps): () => void {
  const subscribe: Kernel["bus"]["subscribe"] = (fn) => k.bus.subscribe(fn);
  // 作業中・回答待ち・送信待ち・再開の待ちが変わって、ロック・止まり方・片付けの知らせのどれかが変わったタスクの要約を送り直す
  const stopLocks = watchTaskLocks({ subscribe, publish: (e) => k.bus.publish(e), watchedRows: () => d.service.tasks.watched(), glanceOf: createTaskGlance(d), log: k.log });
  const stopProgress = watchTaskProgress({ subscribe, rows: () => d.service.tasks.worked(), progressOf: d.chats.progressOf, republish: d.chats.republish, log: k.log });
  // 人・AI がほかで状態を移した・頼み直したタスクの、待っている予約を外す
  const stopOutdated = watchOutdatedRequests({ subscribe, dropOutdated: d.reserved.dropOutdated, warn: (message, err) => k.log.warn(message, err) });
  // つないだチャットの予約の移す先が変わったら、開いているタスク詳細に取り直させる
  const stopMoves = watchReservedMoves({ subscribe, publish: (e) => k.bus.publish(e), moveOf: d.reserved.moveOf, reservedChatIds: d.reservedChatIds, taskOfChat: d.taskOfChat });
  return () => {
    stopLocks();
    stopProgress();
    stopOutdated();
    stopMoves();
  };
}
