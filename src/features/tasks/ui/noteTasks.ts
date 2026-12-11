// tasks が notes の登録先 noteTaskSources に渡すもの: ノートの一覧の「タスク/」の中の行（タスクのフォルダ・完了・取消にしたタスク候補）の状態と、
// 見つからないノートのパスの番号付きのフォルダを、同じ番号のタスクのいまのフォルダへ読み替えた候補
import { TASK_ROOT } from "@shared/tasks/names";
import { relocatedTaskPaths } from "@shared/tasks/relocate";
import type { NoteTaskLookup, NoteTaskSource } from "@/features/notes/ui";
import { noteBadgesOf, taskFoldersOf } from "./noteTaskModel";
import { useTaskBoard } from "./stores";

/** 置き場「タスク/」のないノートのフォルダでは、タスクの一覧を読みに行かない（タスクがないので、どちらも出すものがない） */
function useTaskNoteLookup(projectId: number, roots: readonly string[]): NoteTaskLookup {
  const board = useTaskBoard(projectId, roots.includes(TASK_ROOT)).data;
  const badges = noteBadgesOf(board);
  const folders = taskFoldersOf(board);
  return {
    badgeOf: (path) => badges.get(path) ?? null,
    relocate: (path) => relocatedTaskPaths(path, (number) => folders.get(number) ?? null),
  };
}

export const taskNoteSource: NoteTaskSource = { useLookup: useTaskNoteLookup };
