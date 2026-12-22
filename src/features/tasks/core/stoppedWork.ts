// 止まった作業の取り消し（決まりは stoppedWorkModel.ts）と、そのための一続きの作業の印（db/workChains.ts）。chat の runner と店から、
// 前の作業を頼まれたチャットとその子孫の止まった作業と作ったほうの一続きの作業を集めて決め、chat の forgetStoppedWork（自分で送ったときと同じ道）で取り消す
import type { DatabaseSync } from "node:sqlite";
import { movedWhileStoppedNote } from "@shared/tasks/requests";
import type { Log } from "@/foundation/core/kernel";
import { descendantsOf, type ChatRunner, type ChatStoreDeps } from "@/features/chat/core/index";
import { createWorkChainMarks } from "./db/workChains";
import { chatsToCancel, chatsToNote, type StoppedWorkPlan } from "./stoppedWorkModel";

export interface TaskStoppedWorkDeps {
  db: DatabaseSync;
  chats: Pick<ChatStoreDeps["chats"], "get" | "descendants" | "creatorChain">;
  runner: Pick<ChatRunner, "workChainOf" | "stoppedWork" | "forgetStoppedWork" | "dropWaiting">;
  /** 人が青の状態から移したとき、前の作業を頼まれたチャットと取り消したチャットの次の実行に一度だけ添える知らせを置く（turnParts） */
  note(chatId: number, taskId: number, text: string): void;
  log: Log;
}

export interface TaskStoppedWork {
  /**
   * AI がこのタスクの青の状態へ移した・作業の書き込みをしたとき、そのチャットのいまの一続きの作業に印を付ける（トランザクションの中で呼ぶ。
   * 頼まれる前に始まった作業でも、このタスクの作業として取り消す側にするため）
   */
  mark(taskId: number, chatId: number): void;
  /** 取り消す（トランザクションを確定したあとで呼ぶ。取り消さなければ null） */
  cancel(plan: StoppedWorkPlan | null): void;
  /** そのチャットの待っている再開をみなやめる（送信待ちも止めて残す。作業中のものは除く）。やめた件数を返す */
  dropWaiting(chatIds: readonly number[]): number;
}

export function createTaskStoppedWork(d: TaskStoppedWorkDeps): TaskStoppedWork {
  const marks = createWorkChainMarks(d.db);
  return {
    mark(taskId, chatId) {
      const chain = d.runner.workChainOf(chatId);
      if (chain) marks.add(taskId, chain.id);
    },
    cancel(plan) {
      if (plan === null) return;
      // 状態はもう移してあるので、取り消せなくても移しは止めず、残すだけ
      try {
        const worker = d.chats.get(plan.worker);
        if (!worker) return;
        const family = [worker, ...descendantsOf(d.chats, worker.id)].map((c) => ({
          id: c.id,
          parentId: c.parent_chat_id,
          stopped: d.runner.stoppedWork(c.id),
          creatorChain: d.chats.creatorChain(c.id),
        }));
        const marked = marks.of(plan.taskId);
        const cancelled = chatsToCancel(family, plan, marked);
        for (const id of cancelled) d.runner.forgetStoppedWork(id);
        if (plan.note === null) return;
        const text = movedWhileStoppedNote(plan.number, plan.note);
        for (const id of chatsToNote(cancelled, plan, d.runner.workChainOf(worker.id), marked)) d.note(id, plan.taskId, text);
      } catch (err) {
        d.log.warn("止まった作業を取り消せませんでした", err);
      }
    },
    dropWaiting: (chatIds) => chatIds.filter((id) => d.runner.dropWaiting(id)).length,
  };
}
