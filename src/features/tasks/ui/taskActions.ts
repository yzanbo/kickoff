// タスクとタスク候補の操作（確かめ・API・店への反映）。一覧と 1 件の画面で同じものを使い、失敗はお知らせで出す
import { taskTitle } from "@shared/chat/chatTask";
import type { GitWorktree } from "@shared/foundation/workplace";
import { TRASH_KEEP_DAYS } from "@shared/trash/types";
import { candidateNotePath, taskFolderPath } from "@shared/tasks/names";
import { PROPOSAL_KIND_LABELS, TASK_NAME_MAX, TASK_TEXT_MAX, type CandidateItem, type CandidateState, type TaskDetail, type TaskMoveVia, type TaskSummary } from "@shared/tasks/types";
import { confirm, prompt, reportFailure, type AskCheck } from "@/foundation/ui/kit/ask";
import { worktreeLabel } from "@/foundation/ui/workplace/WorktreePicker";
import { worktreesStore } from "@/foundation/ui/workplace/worktreesStore";
import { confirmLeaveNote, noteDocKey, trashNote } from "@/features/notes/ui";
import { confirmRemoveWorktree } from "@/features/worktrees/ui";
import { tasksApi } from "./api";
import { taskDraftRemoval } from "./detail/addDrafts";
import { prepareLeave } from "@/foundation/ui/document/prepareLeave";
import { taskWindowHeads } from "./related/relatedRequests";
import { forgetCandidateItem, forgetTask, putCandidateItem, putTaskDetail } from "./stores";
import { closingChecksOf, closingChoicesOf, closingPicksOf, doneConfirmTitle, NO_CLOSING_CHOICES, type ClosingChoices, type StateAction } from "./taskStateModel";

/** 失敗をお知らせで出す（呼ぶ側は null を受けて何もしない） */
function report(title: string, e: unknown): null {
  void reportFailure(title)(e);
  return null;
}

// そのタスクのフォルダの中のノートの見分けの頭（未保存の登録簿の key）
const notesHeadOf = (projectId: number, task: TaskSummary): string => `${noteDocKey(projectId, "notes", taskFolderPath(task.folder))}/`;

/**
 * 取消の理由を聞く（複数行。前に書いた理由を下書きに入れる。checks は欄の下に添える）。やめたら null。
 * optional なら空でも決められる（タスクの取消は理由を省ける。タスク候補の取消と、理由を書く・直すときは空では決められない）
 */
async function askCancelReason(
  title: string,
  draft: string | null,
  confirmLabel: string,
  checks: AskCheck[] = [],
  optional = false,
): Promise<{ value: string; checked: boolean[] } | null> {
  const answer = await prompt({ title, label: optional ? "取消の理由（省けます）" : "取消の理由", initial: draft ?? "", multiline: true, maxLength: TASK_TEXT_MAX, confirmLabel, checks, optional });
  return answer ? { value: answer.value, checked: answer.checked } : null;
}

/** 完了・取消のダイアログに添える選び（タスクのチャットとワークツリーの一覧を取り直す。読めなければ添えずに進める） */
async function loadClosingChoices(projectId: number, number: number): Promise<ClosingChoices> {
  const [detail, worktrees] = await Promise.all([
    tasksApi("GET /api/projects/:projectId/tasks/:number", { params: { projectId, number } }).catch(() => null),
    worktreesStore.reload(projectId).catch(() => undefined),
  ]);
  return detail ? closingChoicesOf(detail.chats, worktrees) : NO_CLOSING_CHOICES;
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
    const answer = await askCancelReason(`「${item.name}」を取消にしますか？`, item.cancel_reason, "取消にする");
    if (!answer) return;
    cancel_reason = answer.value;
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
 * 状態を移す（完了は確かめ、取消は理由を聞く（省ける）、ほかはそのまま移す。どれもやめたら移さない）。変えたあとの 1 件を返す。
 * 状態のメニュー・一覧の行を状態の小見出しへ落としたとき・1 件の画面の知らせのボタンで同じ（via に移し方を書き、コアが青へ入れるかを決める）。
 * 確かめのボタンの文は AI の確かめのカードと同じ（PROPOSAL_KIND_LABELS）。
 * 完了・取消のダイアログには「つないだチャットもアーカイブする」と、残っているワークツリーごとの「続けて消す」を添える（どれもはじめは外れている）
 */
export async function moveTaskState(projectId: number, task: TaskSummary, action: StateAction, via: TaskMoveVia): Promise<TaskDetail | null> {
  const params = { projectId, number: task.number };
  if (action.disabled !== null) return null;
  const closing = action.kind === "done" || action.kind === "cancel";
  const choices = closing ? await loadClosingChoices(projectId, task.number) : NO_CLOSING_CHOICES;
  const checks = closingChecksOf(choices, worktreeLabel, action.kind === "done");
  let cancel_reason: string | undefined;
  let checked: boolean[] = [];
  if (action.kind === "done") {
    const answer = await confirm({ title: doneConfirmTitle(task), confirmLabel: PROPOSAL_KIND_LABELS.done, checks });
    if (!answer) return null;
    checked = answer.checked;
  }
  if (action.kind === "cancel") {
    const answer = await askCancelReason(`「${taskTitle(task)}」を取消にしますか？`, task.cancel_reason, PROPOSAL_KIND_LABELS.cancel, checks, true);
    if (!answer) return null;
    cancel_reason = answer.value;
    checked = answer.checked;
  }
  const picks = closingPicksOf(choices, checked);
  let detail: TaskDetail;
  try {
    detail = await tasksApi("PATCH /api/projects/:projectId/tasks/:number", { params, body: { state: action.to, via, cancel_reason, ...(picks.archive ? { archive_chats: true } : {}) } });
    putTaskDetail(projectId, detail);
  } catch (e) {
    return report("状態を変えられませんでした", e);
  }
  // 変えられてから、選んだワークツリーをいつものダイアログで 1 つずつ消す（やめても状態は戻さない。失敗はダイアログが知らせる）
  for (const w of picks.worktrees) await confirmRemoveWorktree(projectId, w, worktreeLabel(w));
  return detail;
}

/**
 * 片付けの知らせの［片付ける］（選んだならつないだチャットもアーカイブし、知らせを消す）。通ったら、選んだワークツリーを人の完了のダイアログと同じく
 * いつものダイアログで 1 つずつ消す（やめても片付けは戻さない。失敗はダイアログが知らせる）
 */
export async function cleanupTask(projectId: number, number: number, picks: { archive: boolean; worktrees: readonly GitWorktree[] }): Promise<void> {
  try {
    putTaskDetail(projectId, await tasksApi("POST /api/projects/:projectId/tasks/:number/cleanup", { params: { projectId, number }, body: { archive_chats: picks.archive } }));
  } catch (e) {
    report("片付けられませんでした", e);
    return;
  }
  for (const w of picks.worktrees) await confirmRemoveWorktree(projectId, w, worktreeLabel(w));
}

/** 片付けの知らせを閉じる（×。片付けず、状態も変えない） */
export async function dismissCleanupNotice(projectId: number, number: number): Promise<void> {
  try {
    putTaskDetail(projectId, await tasksApi("DELETE /api/projects/:projectId/tasks/:number/cleanup-notice", { params: { projectId, number } }));
  } catch (e) {
    report("片付けの知らせを閉じられませんでした", e);
  }
}

/** 取消の理由を書く・直す（前の理由を下書きに入れる） */
export async function editCancelReason(projectId: number, task: TaskSummary): Promise<void> {
  const answer = await askCancelReason(`「${taskTitle(task)}」の取消の理由`, task.cancel_reason, "保存");
  if (!answer) return;
  try {
    putTaskDetail(projectId, await tasksApi("PATCH /api/projects/:projectId/tasks/:number", { params: { projectId, number: task.number }, body: { cancel_reason: answer.value } }));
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
