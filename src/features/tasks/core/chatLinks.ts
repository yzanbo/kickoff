// チャットがどのタスクにつながるかの決め方（純粋な関数。店を読むのは呼ぶ側が渡す読み取り）
import type { TaskLink } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import { taskFolderOfNotePath } from "@shared/tasks/names";

/** 決めるのに使うチャットの項目 */
export type LinkChat = Pick<Chat, "id" | "project_id" | "note_path">;

/** 決めるのに使う読み取り */
export interface ChatLinkReads {
  /** そのチャットの task_chats の行（なければ undefined。task_id が null の行 = 親からの引き継ぎを外した） */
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
 * ① 自分の行（task_id があれば直のつながり、null の行ならタスクなし）→ ② 自分のノートがタスクのフォルダの中ならファイル →
 * ③ いちばん近い先祖（行に task_id があれば引き継ぎ（direct 由来）・null の行ならタスクなし・タスクのフォルダの中のノートのチャットなら引き継ぎ（file 由来））→ ④ なし。
 * つながるのは同じプロジェクトのタスクだけ（ほかのプロジェクトの先祖・タスクはたどらない）
 */
export function resolveChatTaskOrigin(chain: Iterable<LinkChat>, reads: ChatLinkReads): ResolvedTaskLinkOrigin | null {
  let self: LinkChat | null = null;
  for (const chat of chain) {
    const own = self === null;
    self ??= chat;
    if (chat.project_id !== self.project_id) return null;
    const row = reads.rowOf(chat.id);
    if (row) {
      if (row.task_id === null || reads.projectOf(row.task_id) !== self.project_id) return null;
      return { task_id: row.task_id, link: own ? "direct" : "inherited", origin: "direct" };
    }
    const folder = chat.note_path === null ? null : taskFolderOfNotePath(chat.note_path);
    const fromFolder = folder === null ? null : reads.folderTask(self.project_id, folder);
    if (fromFolder !== null) return { task_id: fromFolder, link: own ? "file" : "inherited", origin: "file" };
  }
  return null;
}

/** チャットのタスクを決める（互換の形。task_id と link のみを返す） */
export function resolveChatTask(chain: Iterable<LinkChat>, reads: ChatLinkReads): ResolvedTaskLink | null {
  const found = resolveChatTaskOrigin(chain, reads);
  return found ? { task_id: found.task_id, link: found.link } : null;
}
