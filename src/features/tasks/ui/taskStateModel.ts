// タスクの状態を移す操作の一覧（状態のバッジ・一覧の右クリックの「状態を移す」）と、ロック中に移せない理由・確かめの文・完了・取消に添える選び
import { TASK_STATE_LABELS, TASK_STATES, taskTitle, type TaskState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import { handMoveBlockReason, reviewExitActionsOf } from "@shared/tasks/flow";
import { lockMoveNotice } from "@shared/tasks/lock";
import { PROPOSAL_KIND_LABELS, type TaskMoveVia, type TaskSummary } from "@shared/tasks/types";

/** move = ほかの状態へ進める・戻す・done = 完了へ（確かめる）・cancel = 取消へ（理由を聞く） */
export type StateActionKind = "move" | "done" | "cancel";

export interface StateAction {
  kind: StateActionKind;
  /** 移す先 */
  to: TaskState;
  label: string;
  /** 押せない理由（押せれば null） */
  disabled: string | null;
  /** 移し方（省けば押した操作の移し方。レビューを中断して戻すのは元に戻す（undo）） */
  via?: TaskMoveVia;
}

const order = (state: TaskState): number => TASK_STATES.indexOf(state);

/** stateActionsOf・stateMenuOf・stateDropOf で参照するタスクの最小項目（lock は移す操作の一覧を変えず、メニューとドラッグを止めるのに使う） */
export type StateActionTask = Pick<TaskSummary, "state" | "review_started" | "review_back_state" | "lock">;

/**
 * いまの状態から人が移せる先（進める先を流れの順に、戻す先を近い順に、取消をいつも最後に）。どの状態へも移せるが、
 * AI の番（青）の状態は押せない（handMoveBlockReason。コアと同じ）。ステップの確定は実装中・修正中へ入ったときにコアがするので、仕様作成から実装待ちへもそのまま移す。
 * レビュー中は「レビューを終えて、確認にする」と「レビューを中断して、戻す」だけ（flow.ts の reviewExitActionsOf。コアも同じ決まりで断る）
 */
export function stateActionsOf(task: StateActionTask): StateAction[] {
  const exits = reviewExitActionsOf(task);
  if (exits !== null) return exits.map((a): StateAction => ({ kind: "move", to: a.to, label: a.label, disabled: null, via: a.via }));
  const from = task.state;
  const targets = TASK_STATES.filter((to) => to !== from && to !== "cancelled");
  const forward = targets.filter((to) => order(to) > order(from));
  const back = targets.filter((to) => order(to) < order(from)).reverse();
  const actions = [...forward, ...back].map((to): StateAction => {
    const label = TASK_STATE_LABELS[to];
    if (to === "done") return { kind: "done", to, label: `${PROPOSAL_KIND_LABELS.done}…`, disabled: null };
    return { kind: "move", to, label: order(to) < order(from) ? `${label}に戻す` : `${label}にする`, disabled: handMoveBlockReason(to) };
  });
  if (from !== "cancelled") actions.push({ kind: "cancel", to: "cancelled", label: `${PROPOSAL_KIND_LABELS.cancel}…`, disabled: null });
  return actions;
}

/**
 * 人が状態を移せない理由（ロック中は作業中のチャットの知らせ。ロックしていなければ null）。状態のメニュー・一覧のドラッグ・1 件の画面の知らせのボタンで同じ文を出す。
 * 移す操作の一覧（stateActionsOf）はロックで空にしない（知らせのボタンも、その一覧から移す先を引いて押せないボタンを出すため）
 */
export const moveLockOf = (task: Pick<TaskSummary, "lock">): string | null => (task.lock === null ? null : lockMoveNotice(task.lock));

/** 状態のメニューの中身（locked = 押せない知らせの文だけを出す・actions = 移す操作を並べる） */
export type StateMenu = { kind: "locked"; notice: string } | { kind: "actions"; actions: StateAction[] };

/**
 * 状態のメニュー（1 件の画面の状態のチップ・一覧の行の右クリックの「状態を移す」）の中身。ロック中は項目を出さずに知らせの文だけにする
 * （コアがどの移し方も断るので、レビュー中の「終えて確認にする」「中断して戻す」も出さない）
 */
export function stateMenuOf(task: StateActionTask): StateMenu {
  const notice = moveLockOf(task);
  return notice === null ? { kind: "actions", actions: stateActionsOf(task) } : { kind: "locked", notice };
}

/** チェックのないステップの数の添え書き（完了にする確かめ・前に AI が出した完了の確かめで同じ。残っていても完了にできる。なければ null） */
export function uncheckedStepsNote(task: Pick<TaskSummary, "steps_total" | "steps_checked">): string | null {
  const left = task.steps_total - task.steps_checked;
  return left > 0 ? `チェックのないステップが ${left} 個あります。` : null;
}

/** 完了にする前の確かめ（チェックのないステップが残っていれば数を添える） */
export function doneConfirmOf(task: Pick<TaskSummary, "number" | "name" | "steps_total" | "steps_checked">): { title: string; message: string | undefined } {
  return { title: `「${taskTitle(task)}」を完了にしますか？`, message: uncheckedStepsNote(task) ?? undefined };
}

/** 実装中で、ステップがあり全部にチェックが入っている（AI が実装後レビュー待ちへ移していなければ「実装後レビュー待ちにしますか？」の知らせを出す） */
export const allStepsChecked = (task: Pick<TaskSummary, "state" | "steps_total" | "steps_checked">): boolean =>
  task.state === "implementing" && task.steps_total > 0 && task.steps_checked >= task.steps_total;

/** 「直し」のバッジの文（完了から戻した回数。1 回目は「直し」、2 回目から「直し 2」。戻していなければ null） */
export const fixBadgeLabel = (count: number): string | null => (count <= 0 ? null : count === 1 ? "直し" : `直し ${count}`);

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

/** 完了・取消にするときに添える選び（確かめのカードと人のダイアログで同じ）。openChats: アーカイブしていないタスクのチャットの数 */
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
 * 人の完了・取消のダイアログのチェック（どれもはじめは外れている）: チャットがあれば「つないだチャットもアーカイブする」、
 * 残っているワークツリーごとに「続けてワークツリー「…」を消す」（ダイアログにボタンを置けないので、変えたあといつものワークツリーを消すダイアログを出す）。
 * done: 完了にする（でなければ取消にする）
 */
export function closingChecksOf(c: ClosingChoices, labelOf: (w: GitWorktree) => string, done: boolean): { label: string; help: () => string }[] {
  const after = `${done ? "完了" : "取消"}にしたあと、ワークツリーを消すダイアログを出します`;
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
