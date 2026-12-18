// チャットがどのタスクにつながるかの決め方（純粋な関数。店を読むのは呼ぶ側が渡す読み取り）
import type { TaskLink } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import { taskFolderOfNotePath } from "@shared/tasks/names";

/** 決めるのに使うチャットの項目（parent_chat_id で子チャットかを見る） */
export type LinkChat = Pick<Chat, "id" | "project_id" | "note_path" | "parent_chat_id">;

/** 決めるのに使う読み取り */
export interface ChatLinkReads {
  /** そのチャットの task_chats の行（なければ undefined。task_id が null の行はタスクなし） */
  rowOf(chatId: number): { task_id: number | null } | undefined;
  /** タスクのプロジェクト（ないタスクは null） */
  projectOf(taskId: number): number | null;
  /** プロジェクトのタスクのフォルダの名前から、そのタスクの ID（タスクのフォルダでなければ null） */
  folderTask(projectId: number, folder: string): number | null;
}

export interface ResolvedTaskLink {
  task_id: number;
  link: TaskLink;
}

/** つながりの由来（直結とその子孫 = direct・ノートのファイルとその子孫 = file）付きの解決結果 */
export interface ResolvedTaskLinkOrigin extends ResolvedTaskLink {
  origin: "direct" | "file";
}

/**
 * チャットのタスクと由来（direct / file）を決める。chain は自分・親・親の親…の順（いちばん近いものから。たどれた所まで）。
 * 子チャットは家系のいちばん上の親チャット（親のないチャット）と同じタスクにつながるので、親のあるチャットの行とノートは見ずに上へたどる
 * （子チャットに行が残っていても、親と違うタスクにしない）。いちばん上の親チャットで ① 行（task_id があれば直のつながり（direct 由来）、
 * null の行ならタスクなし）→ ② ノートがタスクのフォルダの中ならファイル（file 由来）→ ③ なし、と決める。自分がいちばん上なら direct / file、
 * 子チャット・孫チャットなら inherited。つながるのは同じプロジェクトのタスクだけ（ほかのプロジェクトの先祖・タスクはたどらない。
 * いちばん上までたどれなければタスクなし）
 */
export function resolveChatTaskOrigin(chain: Iterable<LinkChat>, reads: ChatLinkReads): ResolvedTaskLinkOrigin | null {
  let self: LinkChat | null = null;
  for (const chat of chain) {
    const own = self === null;
    self ??= chat;
    if (chat.project_id !== self.project_id) return null;
    if (chat.parent_chat_id !== null) continue;
    const row = reads.rowOf(chat.id);
    if (row) {
      if (row.task_id === null || reads.projectOf(row.task_id) !== self.project_id) return null;
      return { task_id: row.task_id, link: own ? "direct" : "inherited", origin: "direct" };
    }
    const folder = chat.note_path === null ? null : taskFolderOfNotePath(chat.note_path);
    const fromFolder = folder === null ? null : reads.folderTask(self.project_id, folder);
    return fromFolder === null ? null : { task_id: fromFolder, link: own ? "file" : "inherited", origin: "file" };
  }
  return null;
}

/** チャットのタスクを決める（互換の形。task_id と link のみを返す） */
export function resolveChatTask(chain: Iterable<LinkChat>, reads: ChatLinkReads): ResolvedTaskLink | null {
  const found = resolveChatTaskOrigin(chain, reads);
  return found ? { task_id: found.task_id, link: found.link } : null;
}
