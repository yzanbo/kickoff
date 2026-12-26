// 開いたノートが一覧にない（Finder・AI のシェルで、タスクのフォルダの名前を変えた・動かした。過去のチャットの古いリンクから開いた）とき、
// いまの名前と場所で探し直し、見つかればそのノートに付け替える（タブ・右の欄・別ウィンドウは onRenamed で開き直す）。
// Kickoff の中で動かしたものは followMovedNote が先に付け替える（書きかけも一緒に）ので、動かしている途中は探さない
import { useEffect, useEffectEvent } from "react";
import type { NoteArea } from "@shared/notes/areas";
import { useNoteList } from "@/features/notes/ui/store";
import { isNoteMoving } from "@/features/notes/ui/noteMoving";
import { useNoteRelocate } from "@/features/notes/ui/noteRelocators";
import { relocatedNotePath } from "@/features/notes/ui/noteRelocateModel";

export function useRelocatedNote(projectId: number, area: NoteArea, path: string, onRenamed: (path: string) => void): void {
  const entries = useNoteList(projectId, true, area).data?.entries;
  const target = relocatedNotePath(path, entries, useNoteRelocate(projectId, area, entries));
  const follow = useEffectEvent((to: string) => {
    if (!isNoteMoving(projectId, area, path)) onRenamed(to);
  });
  // 残す: 渡した先が、React の外の店（開いているタブ）を移った先へ付け替える
  useEffect(() => {
    if (target !== null) follow(target);
  }, [target]);
}
