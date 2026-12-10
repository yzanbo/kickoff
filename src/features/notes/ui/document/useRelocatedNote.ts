// 開いたノートが一覧にない（Finder・AI のシェルで、タスクのフォルダの名前を変えた・「タスク/」へ移した）とき、番号付きのフォルダを
// 同じ番号のタスクのいまのフォルダで探し直し、見つかればそのノートに付け替える（タブ・右の欄・別ウィンドウは onRenamed で開き直す）。
// Kickoff の中で動かしたものは followMovedNote が先に付け替える（書きかけも一緒に）ので、動かしている途中は探さない
import { useEffect, useEffectEvent } from "react";
import type { NoteArea } from "@shared/notes/areas";
import { useNoteList } from "@/features/notes/ui/store";
import { isNoteMoving } from "@/features/notes/ui/noteMoving";
import { NO_ROOTS, rootFoldersOf, useNoteTasks } from "@/features/notes/ui/noteTasks";
import { relocatedNotePath } from "@/features/notes/ui/noteRelocateModel";

export function useRelocatedNote(projectId: number, area: NoteArea, path: string, onRenamed: (path: string) => void): void {
  // AI に見せないノートにはタスクの置き場がない
  const notes = area === "notes";
  const entries = useNoteList(projectId, notes, area).data?.entries;
  const tasks = useNoteTasks(projectId, notes ? rootFoldersOf(entries) : NO_ROOTS);
  const target = notes ? relocatedNotePath(path, entries, tasks.relocate) : null;
  const follow = useEffectEvent((to: string) => {
    if (!isNoteMoving(projectId, area, path)) onRenamed(to);
  });
  useEffect(() => {
    if (target !== null) follow(target);
  }, [target]);
}
