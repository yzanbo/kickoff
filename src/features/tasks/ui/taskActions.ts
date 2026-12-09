// タスクと受け箱の候補の操作（確かめ・API・店への反映）。一覧と 1 件の画面で同じものを使い、失敗はお知らせで出す
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { inboxNotePath, taskFolderPath } from "@shared/tasks/names";
import { TASK_NAME_MAX, TASK_TEXT_MAX, type InboxItem, type InboxState, type TaskDetail, type TaskSummary } from "@shared/tasks/types";
import { confirm, prompt, reportFailure } from "@/foundation/ui/kit/ask";
import { confirmLeaveNote, confirmLeaveNotesUnder, trashNote } from "@/features/notes/ui";
import { tasksApi } from "./api";
import { forgetInboxItem, forgetTask, putInboxItem, putTaskDetail } from "./stores";
import { doneConfirmOf, taskTitle, type StateAction } from "./taskStateModel";

/** 失敗をお知らせで出す（呼ぶ側は null を受けて何もしない） */
function report(title: string, e: unknown): null {
  void reportFailure(title)(e);
  return null;
}

/** 取消の理由を聞く（複数行。空では決められない。前に書いた理由を下書きに入れる）。やめたら null */
async function askCancelReason(title: string, draft: string | null, confirmLabel: string): Promise<string | null> {
  const answer = await prompt({ title, label: "取消の理由", initial: draft ?? "", multiline: true, maxLength: TASK_TEXT_MAX, confirmLabel });
  return answer ? answer.value : null;
}

/** 「＋」: タイトルを聞いて受け箱に候補（受け箱/タイトル.md）を作る。作った候補を返す（開くのは呼ぶ側） */
export async function addInboxItem(projectId: number): Promise<InboxItem | null> {
  const answer = await prompt({
    title: "受け箱に候補を入れる",
    message: "受け箱にタイトルの .md を作って開きます。タスクにするかは、あとで決められます。",
    label: "タイトル",
    maxLength: TASK_NAME_MAX,
    confirmLabel: "入れる",
  });
  if (!answer) return null;
  try {
    const item = await tasksApi("POST /api/projects/:projectId/inbox", { params: { projectId }, body: { title: answer.value.trim() } });
    putInboxItem(projectId, item);
    return item;
  } catch (e) {
    return report("受け箱に入れられませんでした", e);
  }
}

/** 候補をタスクにする（次の番号のフォルダへ .md を移して検討中に）。作ったタスクを返す */
export async function inboxToTask(projectId: number, item: InboxItem): Promise<TaskDetail | null> {
  // .md がフォルダへ移るので、開いている書きかけを先に聞く
  if (!(await confirmLeaveNote(projectId, "notes", inboxNotePath(item.path)))) return null;
  try {
    const detail = await tasksApi("POST /api/projects/:projectId/tasks", { params: { projectId }, body: { from_inbox: item.path } });
    forgetInboxItem(projectId, item.path);
    putTaskDetail(projectId, detail);
    return detail;
  } catch (e) {
    return report("タスクにできませんでした", e);
  }
}

/** 候補を済・取消にする・戻す（取消は理由を聞く） */
export async function setInboxState(projectId: number, item: InboxItem, state: InboxState): Promise<void> {
  let cancel_reason: string | undefined;
  if (state === "cancelled") {
    const reason = await askCancelReason(`「${item.name}」を取消にしますか？`, item.cancel_reason, "取消にする");
    if (reason === null) return;
    cancel_reason = reason;
  }
  try {
    putInboxItem(projectId, await tasksApi("PATCH /api/projects/:projectId/inbox", { params: { projectId }, body: { path: item.path, state, cancel_reason } }));
  } catch (e) {
    report("候補を変えられませんでした", e);
  }
}

/** 候補の .md をゴミ箱に入れる（ノートと同じ確かめ） */
export async function trashInboxItem(projectId: number, item: InboxItem): Promise<void> {
  if (await trashNote(projectId, inboxNotePath(item.path))) forgetInboxItem(projectId, item.path);
}

/**
 * 状態を移す（タスク化は確定の API、済は確かめ、取消は理由を聞く）。変えたあとの 1 件を返す。
 * confirmed: 「済にしますか？」の知らせのボタンから（もう聞いたので確かめない）
 */
export async function moveTaskState(projectId: number, task: TaskSummary, action: StateAction, { confirmed = false }: { confirmed?: boolean } = {}): Promise<TaskDetail | null> {
  const params = { projectId, number: task.number };
  if (action.disabled !== null) return null;
  let cancel_reason: string | undefined;
  if (action.kind === "done" && !confirmed) {
    const { title, message } = doneConfirmOf(task);
    if (!(await confirm({ title, message, confirmLabel: "済にする" }))) return null;
  }
  if (action.kind === "cancel") {
    const reason = await askCancelReason(`「${taskTitle(task)}」を取消にしますか？`, task.cancel_reason, "取消にする");
    if (reason === null) return null;
    cancel_reason = reason;
  }
  try {
    const detail =
      action.kind === "confirm"
        ? await tasksApi("POST /api/projects/:projectId/tasks/:number/confirm", { params })
        : await tasksApi("PATCH /api/projects/:projectId/tasks/:number", { params, body: { state: action.to, cancel_reason } });
    putTaskDetail(projectId, detail);
    return detail;
  } catch (e) {
    return report("状態を変えられませんでした", e);
  }
}

/** 取消の理由を書く・直す（前の理由を下書きに入れる） */
export async function editCancelReason(projectId: number, task: TaskSummary): Promise<void> {
  const reason = await askCancelReason(`「${taskTitle(task)}」の取消の理由`, task.cancel_reason, "保存");
  if (reason === null) return;
  try {
    putTaskDetail(projectId, await tasksApi("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: task.number }, body: { cancel_reason: reason } }));
  } catch (e) {
    report("理由を保存できませんでした", e);
  }
}

/** 名前（フォルダの名前）を変える。中のファイルも動くので、開いている書きかけを先に聞く */
export async function renameTask(projectId: number, task: TaskSummary, name: string): Promise<void> {
  if (!(await confirmLeaveNotesUnder(projectId, "notes", taskFolderPath(task.folder)))) return;
  try {
    putTaskDetail(projectId, await tasksApi("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: task.number }, body: { name } }));
  } catch (e) {
    report("名前を変えられませんでした", e);
  }
}

/** タスクを消す（フォルダは Kickoff のゴミ箱へ・管理の情報は消す）。消したら true */
export async function deleteTask(projectId: number, task: TaskSummary): Promise<boolean> {
  const ok = await confirm({
    title: `タスク「${taskTitle(task)}」を消しますか？`,
    message: `フォルダは Kickoff のゴミ箱に入り、${TRASH_KEEP_DAYS} 日は戻せます。つないだチャットは消しません。番号は使い直しません。`,
    confirmLabel: "消す",
    danger: true,
  });
  if (!ok || !(await confirmLeaveNotesUnder(projectId, "notes", taskFolderPath(task.folder)))) return false;
  try {
    await tasksApi("DELETE /api/projects/:projectId/tasks/:number", { params: { projectId, number: task.number } });
    forgetTask(projectId, task.number);
    return true;
  } catch (e) {
    report("タスクを消せませんでした", e);
    return false;
  }
}
