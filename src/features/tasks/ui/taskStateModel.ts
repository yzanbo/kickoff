// タスクの状態を移す操作の一覧（状態のバッジ・一覧の右クリックの「状態を移す」）と、確かめの文・済・取消に添える選び
import { formatTaskNumber, TASK_STATE_LABELS, type TaskState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { GitWorktree } from "@shared/foundation/workplace";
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

/** タスク化を押せない理由（ステップがない。状態のメニューと AI の確かめで同じ） */
export const NEED_STEPS = "ステップを 1 つ以上書くとタスク化できます";

/** いまの状態から人が移せる先（流れの順。取消はいつも最後）。タスク化はステップが 1 つ以上あるときだけ押せる */
export function stateActionsOf(task: Pick<TaskSummary, "state" | "steps_total">): StateAction[] {
  const back = restoreTarget(task.state);
  const actions: StateAction[] = [];
  if (task.state === "considering" && canMove(task.state, "ready")) {
    actions.push({ kind: "confirm", to: "ready", label: "タスク化する", disabled: task.steps_total === 0 ? NEED_STEPS : null });
  }
  if (back !== "running" && canMove(task.state, "running")) actions.push({ kind: "start", to: "running", label: "実行中にする", disabled: null });
  if (canMove(task.state, "done")) actions.push({ kind: "done", to: "done", label: "済にする…", disabled: null });
  if (back !== null) actions.push({ kind: "restore", to: back, label: `${TASK_STATE_LABELS[back]}に戻す`, disabled: null });
  if (canMove(task.state, "cancelled")) actions.push({ kind: "cancel", to: "cancelled", label: "取消にする…", disabled: null });
  return actions;
}

/** タスクの呼び名（確かめの題名。「0063 名前」） */
export const taskTitle = (task: Pick<TaskSummary, "number" | "name">): string => `${formatTaskNumber(task.number)} ${task.name}`;

/** チェックのないステップの数の添え書き（済にする確かめ・AI の済の確かめで同じ。残っていても済にできる。なければ null） */
export function uncheckedStepsNote(task: Pick<TaskSummary, "steps_total" | "steps_checked">): string | null {
  const left = task.steps_total - task.steps_checked;
  return left > 0 ? `チェックのないステップが ${left} 個あります。` : null;
}

/** 済にする前の確かめ（チェックのないステップが残っていれば数を添える） */
export function doneConfirmOf(task: Pick<TaskSummary, "number" | "name" | "steps_total" | "steps_checked">): { title: string; message: string | undefined } {
  return { title: `「${taskTitle(task)}」を済にしますか？`, message: uncheckedStepsNote(task) ?? undefined };
}

/** 実行中で、ステップがあり全部にチェックが入っている（「済にしますか？」の知らせを出す。自動では済にしない） */
export const allStepsChecked = (task: Pick<TaskSummary, "state" | "steps_total" | "steps_checked">): boolean =>
  task.state === "running" && task.steps_total > 0 && task.steps_checked >= task.steps_total;

/** 取消の理由の 1 行目（一覧の行に薄く出す。書かれていなければ null） */
export function firstLine(text: string | null): string | null {
  const line = text?.split("\n").find((l) => l.trim() !== "");
  return line?.trim() ?? null;
}

/**
 * タスクのチャットが作業しているワークツリーのうち、まだ残っているもの（本体・フォルダのなくなったものを除く。一覧の順）。
 * ワークツリーの一覧が届く前（undefined）は出さない
 */
export function remainingWorktrees(chats: readonly Pick<Chat, "worktree_path">[], worktrees: readonly GitWorktree[] | undefined): GitWorktree[] {
  const used = new Set(chats.flatMap((c) => (c.worktree_path === null ? [] : [c.worktree_path])));
  return (worktrees ?? []).filter((w) => !w.main && !w.prunable && used.has(w.path));
}

/** アーカイブしていないタスクのチャットの数（「つないだチャットもアーカイブする」を出すか） */
export const openChatCount = (chats: readonly Pick<Chat, "archived_at">[]): number => chats.filter((c) => c.archived_at === null).length;

/** 済・取消にするときに添える選び（確かめのカードと人のダイアログで同じ）。openChats: アーカイブしていないタスクのチャットの数 */
export interface ClosingChoices {
  openChats: number;
  worktrees: GitWorktree[];
}

export const NO_CLOSING_CHOICES: ClosingChoices = { openChats: 0, worktrees: [] };

export const closingChoicesOf = (chats: readonly Pick<Chat, "archived_at" | "worktree_path">[], worktrees: readonly GitWorktree[] | undefined): ClosingChoices => ({
  openChats: openChatCount(chats),
  worktrees: remainingWorktrees(chats, worktrees),
});

export const ARCHIVE_CHATS_LABEL = "つないだチャットもアーカイブする";

/** 「つないだチャットもアーカイブする」の添え書き（アーカイブはコアが作業中のチャットを除いて行う） */
export const archiveChatsHelp = (openChats: number): string => `タスクのチャット ${openChats} 件（作業中のものはアーカイブしません）`;

/**
 * 人の済・取消のダイアログのチェック（どれもはじめは外れている）: チャットがあれば「つないだチャットもアーカイブする」、
 * 残っているワークツリーごとに「続けてワークツリー「…」を消す」（ダイアログにボタンを置けないので、変えたあといつものワークツリーを消すダイアログを出す）。
 * done: 済にする（でなければ取消にする）
 */
export function closingChecksOf(c: ClosingChoices, labelOf: (w: GitWorktree) => string, done: boolean): { label: string; help: () => string }[] {
  const after = `${done ? "済" : "取消"}にしたあと、ワークツリーを消すダイアログを出します`;
  return [
    ...(c.openChats > 0 ? [{ label: ARCHIVE_CHATS_LABEL, help: () => archiveChatsHelp(c.openChats) }] : []),
    ...c.worktrees.map((w) => ({ label: `続けてワークツリー「${labelOf(w)}」を消す`, help: () => after })),
  ];
}

/** ダイアログのチェックの状態（closingChecksOf の順）から、選んだもの */
export function closingPicksOf(c: ClosingChoices, checked: readonly boolean[]): { archive: boolean; worktrees: GitWorktree[] } {
  const first = c.openChats > 0 ? 1 : 0;
  return { archive: first === 1 && checked[0] === true, worktrees: c.worktrees.filter((_, i) => checked[first + i] === true) };
}
