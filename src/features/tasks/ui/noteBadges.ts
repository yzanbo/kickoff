// tasks が notes の登録先 noteTaskBadges に渡すもの: ノートの一覧の「タスク/」の中の行（タスクのフォルダ・受け箱の済・取消の候補）の状態
import { TASK_ROOT } from "@shared/tasks/names";
import type { NoteTaskBadge, NoteTaskBadgeSource } from "@/features/notes/ui";
import { noteBadgesOf } from "./noteBadgeModel";
import { useTaskBoard } from "./stores";

/** ノートの行のバッジを引く関数（置き場「タスク/」のないノートのフォルダでは、タスクの一覧を読みに行かない） */
function useTaskNoteBadges(projectId: number, roots: readonly string[]): (path: string) => NoteTaskBadge | null {
  const board = useTaskBoard(projectId, roots.includes(TASK_ROOT));
  const badges = noteBadgesOf(board.data);
  return (path) => badges.get(path) ?? null;
}

export const taskNoteBadges: NoteTaskBadgeSource = { useBadges: useTaskNoteBadges };
