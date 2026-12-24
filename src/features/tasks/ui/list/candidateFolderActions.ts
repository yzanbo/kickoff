// タスク候補の中のフォルダをゴミ箱に入れる操作（フォルダの行の右クリック）。作る・名前を変えるのは candidateActions.ts
import { candidateNotePath } from "@shared/tasks/names";
import { trashNote } from "@/features/notes/ui";
import { reloadTaskBoard } from "@/features/tasks/ui/stores";

/** フォルダを中のタスク候補ごと Kickoff のゴミ箱に入れる（ノートと同じ確かめに、中の候補の数（完了・取消も）を出す） */
export async function trashCandidateFolder(projectId: number, heading: string, count: number): Promise<void> {
  const contents = count > 0 ? `中のタスク候補 ${count} 件（完了・取消を含む）も一緒にゴミ箱に入ります。` : "中にタスク候補はありません。";
  if (await trashNote(projectId, "notes", candidateNotePath(heading), true, contents)) reloadTaskBoard(projectId);
}
