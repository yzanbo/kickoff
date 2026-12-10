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

/**
 * チャットのタスクを決める。chain は自分・親・親の親…の順（いちばん近いものから。たどれた所まで）。決まった所で読むのをやめるので、
 * 先祖は読み進めたぶんだけ引くもの（chat の lineageUpward）を渡せばよい。
 * ① 自分の行（task_id があれば直のつながり、null の行ならタスクなし）→ ② 自分のノートがタスクのフォルダの中ならファイル →
 * ③ いちばん近い先祖（行に task_id があれば引き継ぎ・null の行ならタスクなし・タスクのフォルダの中のノートのチャットなら引き継ぎ）→ ④ なし。
 * つながるのは同じプロジェクトのタスクだけ（ほかのプロジェクトの先祖・タスクはたどらない）
 */
export function resolveChatTask(chain: Iterable<LinkChat>, reads: ChatLinkReads): ResolvedTaskLink | null {
  let self: LinkChat | null = null;
  for (const chat of chain) {
    const own = self === null;
    self ??= chat;
    if (chat.project_id !== self.project_id) return null;
    const row = reads.rowOf(chat.id);
    if (row) {
      if (row.task_id === null || reads.projectOf(row.task_id) !== self.project_id) return null;
      return { task_id: row.task_id, link: own ? "direct" : "inherited" };
    }
    const folder = chat.note_path === null ? null : taskFolderOfNotePath(chat.note_path);
    const fromFolder = folder === null ? null : reads.folderTask(self.project_id, folder);
    if (fromFolder !== null) return { task_id: fromFolder, link: own ? "file" : "inherited" };
  }
  return null;
}
