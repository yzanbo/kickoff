// チャットとタスクのつながりの店（task_chats）。チャットごとに 1 行で、task_id が null の行は「親からの引き継ぎを外した」。
// チャット・タスクを消したら行も消える（表の ON DELETE CASCADE）。知らせ（SSE の tasks・chat）は chats.ts が出す
import type { DatabaseSync } from "node:sqlite";
import type { Actor } from "@shared/tasks/types";
import type { Clock } from "@/foundation/core/clock";
import { taskChatsTable } from "@/features/tasks/core/schema";

export type LinkRow = ReturnType<ReturnType<typeof taskChatsTable.on>["list"]>[number];

export function createLinkStore(db: DatabaseSync, clock: Pick<Clock, "iso">) {
  const links = taskChatsTable.on(db);
  return {
    /** そのチャットの行（なければ undefined） */
    get: (chatId: number): LinkRow | undefined => links.get(chatId),
    /** タスクに直につないだチャットの ID（引き継ぎ・ファイルのチャットは入らない。それも入れるのは tasks の chatIdsOf） */
    directChatIdsOf: (taskId: number): number[] => links.list("task_id = ?", [taskId]).map((r) => r.chat_id),
    /** つなぐ（taskId が null なら、親からの引き継ぎを外した印。前の行は置き換える） */
    set(chatId: number, taskId: number | null, by: Actor): void {
      const values = { task_id: taskId, linked_by: by, linked_at: clock.iso() };
      if (links.get(chatId)) links.update(chatId, values);
      else links.insert({ chat_id: chatId, ...values });
    },
    remove: (chatId: number): boolean => links.remove(chatId),
  };
}
