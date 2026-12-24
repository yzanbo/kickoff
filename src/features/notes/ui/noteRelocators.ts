// notes の登録先 noteRelocators: 見つからないノートのパスから、いまありそうな場所を答えるもの（上の機能が contributes.ts で登録する）。
// パスだけで決まるものはここに、タスクの一覧も要るもの（番号付きのフォルダ）は noteTaskSources に登録し、リンク先と開いたノートの探し直しは useNoteRelocate で両方を見る
import type { NoteArea } from "@shared/notes/areas";
import type { NoteEntry } from "@shared/notes/types";
import { definePoint } from "@/foundation/ui/points";
import { useNoteTasks } from "./noteTasks";

export interface NoteRelocatorSource {
  id: string;
  /** ありそうな場所（先に当てる順。path も答えも置き場のフォルダからの相対。思い当たらなければ []。あるかは呼ぶ側が一覧で確かめる） */
  paths(area: NoteArea, path: string): readonly string[];
}

export const noteRelocators = definePoint<NoteRelocatorSource>("noteRelocators", { key: (r) => r.id });

/** 見つからないノートのパスの、ありそうな場所を答える関数（entries はその置き場の一覧。AI に見せないノートにはタスクの置き場がないので、タスクには聞かない） */
export function useNoteRelocate(projectId: number, area: NoteArea, entries: readonly NoteEntry[] | undefined): (path: string) => readonly string[] {
  const tasks = useNoteTasks(projectId, area, entries);
  return (path) => [...(area === "notes" ? tasks.relocate(path) : []), ...noteRelocators.items().flatMap((r) => r.paths(area, path))];
}
