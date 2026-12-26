// タスクの片付けで、つないだチャットをまとめてアーカイブする・ゴミ箱に入れる
import type { ChatRemoveAction } from "@shared/chat/chatCleanup";
import { chatName, type Chat } from "@shared/chat/types";
import { errorMessage } from "@shared/foundation/errors";
import type { Project } from "@shared/projects/types";
import { Conflict } from "@/foundation/core/errors";
import type { ChatStoreDeps, WorkplaceHold } from "@/features/chat/core/index";
import type { TaskRow } from "./db/tasks";

export interface ChatCleanUpDeps {
  chats: Pick<ChatStoreDeps["chats"], "descendants">;
  /** そのチャット自身から、親・親の親…の順 */
  upward(chat: Chat): Iterable<Chat>;
  busy(chatId: number): boolean;
  /** 子孫ごとアーカイブする・ゴミ箱に入れる（作業中・片付け中のものがあれば Conflict。own = 片付けている自分の印。chat の removeByUser） */
  removeFamily(action: ChatRemoveAction, chat: Chat, own: WorkplaceHold): void;
  /** タスクにいまつながるチャット */
  chatsOf(project: Project, task: TaskRow): Chat[];
}

export interface ChatCleanUpResult {
  /** 片付けた数（子孫は数えない） */
  cleaned: number;
  /** 作業中なので残したチャットの名前 */
  kept: string[];
  /** ほかの理由で断られたもの */
  refused: { name: string; reason: string }[];
}

/**
 * つないだチャットをアーカイブする・削除する（アーカイブ済みのチャットは、削除する先祖と一緒に入るもののほかは触らない）。
 * own = 片付けている自分の印（自分の片付けの中なので断られないように）
 */
export const createChatCleanUp =
  (d: ChatCleanUpDeps) =>
  (project: Project, task: TaskRow, action: ChatRemoveAction, own: WorkplaceHold): ChatCleanUpResult => {
    const open = d.chatsOf(project, task).filter((c) => c.archived_at === null);
    const ids = new Set(open.map((c) => c.id));
    // 子孫は先祖と一緒に片付くので、先祖がこの中にあるものは任せる（すぐ上の親だけを見ると、親だけがアーカイブ済みの孫を 2 回片付けてしまう）。
    // 片付け始める前に決める（ゴミ箱に入れた先祖は店から引けず、あとから見ると子孫が先頭に見える）
    const tops = open.filter((c) => ![...d.upward(c)].some((x) => x.id !== c.id && ids.has(x.id)));
    const result: ChatCleanUpResult = { cleaned: 0, kept: [], refused: [] };
    for (const c of tops) {
      const name = chatName(c, "ui");
      if ([c, ...d.chats.descendants(c.id)].some((x) => (action === "delete" || x.archived_at === null) && d.busy(x.id))) {
        result.kept.push(name);
        continue;
      }
      try {
        d.removeFamily(action, c, own);
        result.cleaned += 1;
      } catch (err) {
        if (!(err instanceof Conflict)) throw err;
        result.refused.push({ name, reason: errorMessage(err) });
      }
    }
    return result;
  };
