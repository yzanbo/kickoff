// notes の noteTaskSources に渡すものの計算: ノートの一覧の行のバッジ（タスクのフォルダにはタスクの状態、受け箱の済・取消の候補にはその状態）と、
// 見つからないノートの探し直しに使う、番号 → いまのフォルダ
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

/** 番号 → いまのフォルダの名前（フォルダが見つからないタスクは入れない。一覧がまだなければ空） */
export function taskFoldersOf(board: TaskBoard | undefined): ReadonlyMap<number, string> {
  return new Map((board?.tasks ?? []).filter((t) => !t.folder_missing).map((t) => [t.number, t.folder]));
}
