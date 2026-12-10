// ノートの一覧の行のバッジ（notes の noteTaskBadges）の計算: タスクのフォルダにはタスクの状態、受け箱の済・取消の候補にはその状態
import { inboxNotePath, taskFolderPath } from "@shared/tasks/names";
import { INBOX_STATE_LABELS, type TaskBoard } from "@shared/tasks/types";
import type { NoteTaskBadge } from "@/features/notes/ui";

/**
 * ノートのフォルダからの相対パス → バッジ（一覧がまだなければ空）。フォルダが見つからないタスクは、覚えた名前の行がほかのものかもしれないので出さない。
 * 受け箱にある候補は印を付けない（受け箱の中にあること自体が「まだ」を表すため）
 */
export function noteBadgesOf(board: TaskBoard | undefined): ReadonlyMap<string, NoteTaskBadge> {
  const badges = new Map<string, NoteTaskBadge>();
  if (!board) return badges;
  for (const task of board.tasks) if (!task.folder_missing) badges.set(taskFolderPath(task.folder), { state: task.state });
  for (const item of board.inbox) if (item.state !== "open") badges.set(inboxNotePath(item.path), { state: item.state, label: INBOX_STATE_LABELS[item.state] });
  return badges;
}
