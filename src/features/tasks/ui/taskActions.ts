// タスクとタスク候補の操作（確かめ・API・店への反映）。一覧と 1 件の画面で同じものを使い、失敗はお知らせで出す
import { taskTitle } from "@shared/chat/chatTask";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { candidateNotePath, taskFolderPath } from "@shared/tasks/names";
import { TASK_NAME_MAX, TASK_TEXT_MAX, type CandidateItem, type CandidateState, type TaskDetail, type TaskMoveVia, type TaskSummary } from "@shared/tasks/types";
import { confirm, prompt, reportFailure } from "@/foundation/ui/kit/ask";
import { confirmLeaveNote, noteDocKey, trashNote } from "@/features/notes/ui";
import { tasksApi } from "./api";
import { askCancelTask } from "./closing/CancelTaskDialog";
import { taskDraftRemoval } from "./detail/addDrafts";
import { prepareLeave } from "@/foundation/ui/document/prepareLeave";
import { taskWindowHeads } from "./related/relatedRequests";
import { forgetCandidateItem, forgetTask, putCandidateItem, putTaskDetail } from "./stores";
import type { StateAction } from "./taskStateModel";

/** 失敗をお知らせで出す（呼ぶ側は null を受けて何もしない） */
function report(title: string, e: unknown): null {
  void reportFailure(title)(e);
  return null;
}

// そのタスクのフォルダの中のノートの見分けの頭（未保存の登録簿の key）
const notesHeadOf = (projectId: number, task: TaskSummary): string => `${noteDocKey(projectId, "notes", taskFolderPath(task.folder))}/`;

/** 取消の理由を聞く（タスク候補の取消と、タスクの理由を書く・直すとき。前に書いた理由を下書きに入れる。空では決められない）。やめたら null */
async function askCancelReason(title: string, draft: string | null, confirmLabel: string): Promise<string | null> {
  const answer = await prompt({ title, label: "取消の理由", initial: draft ?? "", multiline: true, maxLength: TASK_TEXT_MAX, confirmLabel });
  return answer?.value ?? null;
}

/** 「＋」: タイトルを聞いてタスク候補（タスク候補/フォルダ/タイトル.md。heading が null なら直下）を作る。作った候補を返す（開くのは呼ぶ側） */
export async function addCandidateItem(projectId: number, heading: string | null = null): Promise<CandidateItem | null> {
  const answer = await prompt({
    title: heading === null ? "タスク候補を入れる" : `「${heading}」にタスク候補を入れる`,
    message: "思いついたことを、まずここに書いておけます。タイトルの .md を作って開きます。タスク化するかは、あとで決められます。",
    label: "タイトル",
    maxLength: TASK_NAME_MAX,
    confirmLabel: "入れる",
  });
  if (!answer) return null;
  try {
    const item = await tasksApi("POST /api/projects/:projectId/candidates", { params: { projectId }, body: { title: answer.value.trim(), heading } });
    putCandidateItem(projectId, item);
    return item;
  } catch (e) {
    return report("タスク候補を入れられませんでした", e);
  }
}

/** 候補をタスク化する（次の番号のフォルダへ .md を移して仕様作成に）。作ったタスクを返す */
export async function candidateToTask(projectId: number, item: CandidateItem): Promise<TaskDetail | null> {
  // .md がフォルダへ移るので、開いている書きかけを先に聞く
  if (!(await confirmLeaveNote(projectId, "notes", candidateNotePath(item.path)))) return null;
  try {
    const detail = await tasksApi("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { from_candidate: item.path } });
    forgetCandidateItem(projectId, item.path);
    putTaskDetail(projectId, detail);
    return detail;
  } catch (e) {
    return report("タスク化できませんでした", e);
  }
}

/** 候補を完了・取消にする・戻す（取消は理由を聞く） */
export async function setCandidateState(projectId: number, item: CandidateItem, state: CandidateState): Promise<void> {
  let cancel_reason: string | undefined;
  if (state === "cancelled") {
    const reason = await askCancelReason(`「${item.name}」を取消にしますか？`, item.cancel_reason, "取消にする");
    if (reason === null) return;
    cancel_reason = reason;
  }
  try {
    putCandidateItem(projectId, await tasksApi("PATCH /api/projects/:projectId/candidates", { params: { projectId }, body: { path: item.path, state, cancel_reason } }));
  } catch (e) {
    report("候補を変えられませんでした", e);
  }
}

/** 候補の .md をゴミ箱に入れる（ノートと同じ確かめ） */
export async function trashCandidateItem(projectId: number, item: CandidateItem): Promise<void> {
  if (await trashNote(projectId, "notes", candidateNotePath(item.path), false)) forgetCandidateItem(projectId, item.path);
}

/**
 * 状態を移す（取消はダイアログで理由（省ける）と片付けを聞く。ほかはそのまま移す。やめたら移さない）。変えたあとの 1 件を返す。
 * 状態のメニュー・一覧の行を状態の小見出しへ落としたとき・「次にやること」の枠のボタンで同じ（via に移し方を書き、コアが青へ入れるかを決める）。
 * 完了へはここから移せない（完了確認の画面が片付けと一緒に移す。closing/useClosing）
 */
export async function moveTaskState(projectId: number, task: TaskSummary, action: StateAction, via: TaskMoveVia): Promise<TaskDetail | null> {
  if (action.disabled !== null) return null;
  if (action.kind === "cancel") return askCancelTask(projectId, task);
  try {
    const detail = await tasksApi("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: task.number }, body: { state: action.to, via } });
    putTaskDetail(projectId, detail);
    return detail;
  } catch (e) {
    return report("状態を変えられませんでした", e);
  }
}

/** 片付けの知らせを閉じる（×。片付けず、状態も変えない） */
export async function dismissClosingNotice(projectId: number, number: number): Promise<void> {
  try {
    putTaskDetail(projectId, await tasksApi("DELETE /api/projects/:projectId/tasks/:number/cleanup-notice", { params: { projectId, number } }));
  } catch (e) {
    report("片付けの知らせを閉じられませんでした", e);
  }
}

/** 取消の理由を書く・直す（前の理由を下書きに入れる） */
export async function editCancelReason(projectId: number, task: TaskSummary): Promise<void> {
  const cancel_reason = await askCancelReason(`「${taskTitle(task)}」の取消の理由`, task.cancel_reason, "保存");
  if (cancel_reason === null) return;
  try {
    putTaskDetail(projectId, await tasksApi("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: task.number }, body: { cancel_reason } }));
  } catch (e) {
    report("理由を保存できませんでした", e);
  }
}

/** 名前（フォルダの名前）を変える。中のファイルも動くので、開いている書きかけを先に聞く */
export async function renameTask(projectId: number, task: TaskSummary, name: string): Promise<void> {
  try {
    const leave = await prepareLeave({ windows: [], under: [notesHeadOf(projectId, task)] }, "タスクの名前を変えます。");
    if (!leave) return;
    try {
      // 変えたあとは開いているノートの見分け（パス）が変わり、捨てるものを引けなくなるので、先に捨てる（変えられなければ戻す）
      await leave.discard();
      putTaskDetail(projectId, await tasksApi("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: task.number }, body: { name } }));
    } catch (e) {
      await leave.undo();
      throw e;
    } finally {
      await leave.release();
    }
  } catch (e) {
    report("名前を変えられませんでした", e);
  }
}

/** タスクを消す（フォルダは Kickoff のゴミ箱へ・管理の情報は消す。そのタスクの別ウィンドウは閉じる）。消したら true */
export async function deleteTask(projectId: number, task: TaskSummary): Promise<boolean> {
  const ok = await confirm({
    title: `タスク「${taskTitle(task)}」を消しますか？`,
    message: `フォルダは Kickoff のゴミ箱に入り、${TRASH_KEEP_DAYS} 日は戻せます。つないだチャットは消しません。番号は使い直しません。`,
    confirmLabel: "消す",
    danger: true,
  });
  if (!ok) return false;
  try {
    const leave = await prepareLeave({ windows: taskWindowHeads({ projectId, number: task.number }), under: [notesHeadOf(projectId, task)] }, "タスクを消します。");
    if (!leave) return false;
    try {
      const before = taskDraftRemoval(projectId, task.number);
      await tasksApi("DELETE /api/projects/:projectId/tasks/:number", { params: { projectId, number: task.number } });
      // 消せたと決まってから捨てる（消せなければ、「保存しない」と答えたものも残す）
      await leave.close();
      if (taskDraftRemoval(projectId, task.number) === before) await forgetTask(projectId, task.number);
      return true;
    } finally {
      await leave.release();
    }
  } catch (e) {
    report("タスクを消せませんでした", e);
    return false;
  }
}
