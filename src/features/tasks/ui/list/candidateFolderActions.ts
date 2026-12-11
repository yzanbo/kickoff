// タスク候補の中のフォルダ（見出し）の操作（タスク候補の見出しの行・フォルダの行の右クリック）。名前を聞く・確かめる・API・一覧の取り直し。失敗はお知らせで出す
import { baseName, joinPath } from "@shared/foundation/path";
import { candidateNotePath } from "@shared/tasks/names";
import { TASK_NAME_MAX } from "@shared/tasks/types";
import { prompt, reportFailure } from "@/foundation/ui/kit/ask";
import { confirmLeaveNotesUnder, trashNote } from "@/features/notes/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { reloadTaskBoard } from "@/features/tasks/ui/stores";

/** フォルダを作る（parent の中。null はタスク候補の直下）。名前を聞き、作ったら一覧を取り直す（空のフォルダも一覧に出る） */
export async function addCandidateFolder(projectId: number, parent: string | null): Promise<void> {
  const answer = await prompt({
    title: parent === null ? "フォルダを作る" : `「${baseName(parent)}」の中にフォルダを作る`,
    message: "タスク候補をフォルダに分けて置けます。",
    label: "フォルダの名前",
    maxLength: TASK_NAME_MAX,
    confirmLabel: "作る",
  });
  if (!answer) return;
  try {
    await tasksApi("POST /api/projects/:projectId/candidate-folders", { params: { projectId }, body: { heading: joinPath(parent, answer.value.trim()) } });
    reloadTaskBoard(projectId);
  } catch (e) {
    void reportFailure("フォルダを作れませんでした")(e);
  }
}

/** フォルダの名前を変える（同じ親の中のまま。中のノートの書きかけを先に聞く。中のタスク候補・ノートのチャットは付いていく） */
export async function renameCandidateFolder(projectId: number, heading: string): Promise<void> {
  const answer = await prompt({ title: "フォルダの名前を変える", label: "フォルダの名前", initial: baseName(heading), maxLength: TASK_NAME_MAX, confirmLabel: "変える" });
  if (!answer || answer.value.trim() === baseName(heading)) return;
  if (!(await confirmLeaveNotesUnder(projectId, "notes", candidateNotePath(heading)))) return;
  try {
    await tasksApi("PATCH /api/projects/:projectId/candidate-folders", { params: { projectId }, body: { heading, name: answer.value.trim() } });
    reloadTaskBoard(projectId);
  } catch (e) {
    void reportFailure("フォルダの名前を変えられませんでした")(e);
  }
}

/** フォルダを中のタスク候補ごと Kickoff のゴミ箱に入れる（ノートと同じ確かめに、中の候補の数（完了・取消も）を出す） */
export async function trashCandidateFolder(projectId: number, heading: string, count: number): Promise<void> {
  const contents = count > 0 ? `中のタスク候補 ${count} 件（完了・取消を含む）も一緒にゴミ箱に入ります。` : "中にタスク候補はありません。";
  if (await trashNote(projectId, "notes", candidateNotePath(heading), true, contents)) reloadTaskBoard(projectId);
}
