// タスクの状態を移す操作の一覧（状態のバッジ・一覧の右クリックの「状態を移す」）と、確かめの文
import { formatTaskNumber, TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import { canMove, restoreTarget } from "@shared/tasks/flow";
import type { TaskSummary } from "@shared/tasks/types";

/** confirm = タスク化（ステップを確定して実行待ちへ）・start = 実行中へ・done = 済へ（確かめる）・cancel = 取消へ（理由を聞く）・restore = 済・取消から戻す */
export type StateActionKind = "confirm" | "start" | "done" | "cancel" | "restore";

export interface StateAction {
  kind: StateActionKind;
  /** 移す先 */
  to: TaskState;
  label: string;
  /** 押せない理由（押せれば null） */
  disabled: string | null;
}

/** いまの状態から人が移せる先（流れの順。取消はいつも最後）。タスク化はステップが 1 つ以上あるときだけ押せる */
export function stateActionsOf(task: Pick<TaskSummary, "state" | "steps_total">): StateAction[] {
  const back = restoreTarget(task.state);
  const actions: StateAction[] = [];
  if (task.state === "considering" && canMove(task.state, "ready")) {
    actions.push({ kind: "confirm", to: "ready", label: "タスク化する", disabled: task.steps_total === 0 ? "ステップを 1 つ以上書くとタスク化できます" : null });
  }
  if (back !== "running" && canMove(task.state, "running")) actions.push({ kind: "start", to: "running", label: "実行中にする", disabled: null });
  if (canMove(task.state, "done")) actions.push({ kind: "done", to: "done", label: "済にする…", disabled: null });
  if (back !== null) actions.push({ kind: "restore", to: back, label: `${TASK_STATE_LABELS[back]}に戻す`, disabled: null });
  if (canMove(task.state, "cancelled")) actions.push({ kind: "cancel", to: "cancelled", label: "取消にする…", disabled: null });
  return actions;
}

/** タスクの呼び名（確かめの題名。「0063 名前」） */
export const taskTitle = (task: Pick<TaskSummary, "number" | "name">): string => `${formatTaskNumber(task.number)} ${task.name}`;

/** 済にする前の確かめ（チェックのないステップが残っていれば数を添える。残っていても済にできる） */
export function doneConfirmOf(task: Pick<TaskSummary, "number" | "name" | "steps_total" | "steps_checked">): { title: string; message: string | undefined } {
  const left = task.steps_total - task.steps_checked;
  return { title: `「${taskTitle(task)}」を済にしますか？`, message: left > 0 ? `チェックのないステップが ${left} 個あります。` : undefined };
}

/** 実行中で、ステップがあり全部にチェックが入っている（「済にしますか？」の知らせを出す。自動では済にしない） */
export const allStepsChecked = (task: Pick<TaskSummary, "state" | "steps_total" | "steps_checked">): boolean =>
  task.state === "running" && task.steps_total > 0 && task.steps_checked >= task.steps_total;

/** 取消の理由の 1 行目（一覧の行に薄く出す。書かれていなければ null） */
export function firstLine(text: string | null): string | null {
  const line = text?.split("\n").find((l) => l.trim() !== "");
  return line?.trim() ?? null;
}
