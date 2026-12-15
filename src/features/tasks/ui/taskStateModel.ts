// タスクの状態を移す操作の一覧（状態のバッジ・一覧の右クリックの「状態を移す」）と、確かめの文・完了・取消に添える選び
import { TASK_STATE_LABELS, TASK_STATES, taskTitle, type TaskState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import { canMove, doneBlockReason, REVIEW_FIX_NEED_FINDINGS } from "@shared/tasks/flow";
import { PROPOSAL_KIND_LABELS, type TaskSummary } from "@shared/tasks/types";

/** confirm = 実行待ちにする（ステップを確定する）・move = ほかの状態へ進める・戻す・done = 完了へ（確かめる）・cancel = 取消へ（理由を聞く） */
export type StateActionKind = "confirm" | "move" | "done" | "cancel";

export interface StateAction {
  kind: StateActionKind;
  /** 移す先 */
  to: TaskState;
  label: string;
  /** 押せない理由（押せれば null） */
  disabled: string | null;
}

/** 「実行待ちにする」を押せない理由（いまの回の実行のリストが空。状態のメニューと AI の確かめで同じ） */
export const NEED_STEPS = "実行のステップを 1 つ以上書くと実行待ちにできます";

const order = (state: TaskState): number => TASK_STATES.indexOf(state);

/** stateActionsOf・stateDropOf で参照するタスクの最小項目 */
export type StateActionTask = Pick<TaskSummary, "state" | "steps_total"> & Partial<Pick<TaskSummary, "needs_re_review" | "open_findings_count">>;

/**
 * いまの状態から人が移せる先（進める先を流れの順に、戻す先を近い順に、取消をいつも最後に）。
 * 実行待ちにするのはステップが 1 つ以上あるときだけ押せる。完了・レビュー指摘修正中への移行条件もコア（doneBlockReason・REVIEW_FIX_NEED_FINDINGS）と同じ
 */
export function stateActionsOf(task: StateActionTask): StateAction[] {
  const from = task.state;
  const targets = TASK_STATES.filter((to) => to !== "cancelled" && canMove(from, to));
  const forward = targets.filter((to) => order(to) > order(from));
  const back = targets.filter((to) => order(to) < order(from)).reverse();
  const actions = [...forward, ...back].map((to): StateAction => {
    const label = TASK_STATE_LABELS[to];
    if (to === "ready" && from === "considering") return { kind: "confirm", to, label: PROPOSAL_KIND_LABELS.confirm_steps, disabled: task.steps_total === 0 ? NEED_STEPS : null };
    if (to === "done") {
      const disabled = doneBlockReason({ state: from, needs_re_review: task.needs_re_review ?? false, open_findings_count: task.open_findings_count ?? 0 });
      return { kind: "done", to, label: `${PROPOSAL_KIND_LABELS.done}…`, disabled };
    }
    if (to === "review_fixing") return { kind: "move", to, label: `${label}にする`, disabled: REVIEW_FIX_NEED_FINDINGS };
    return { kind: "move", to, label: order(to) < order(from) ? `${label}に戻す` : `${label}にする`, disabled: null };
  });
  if (canMove(from, "cancelled")) actions.push({ kind: "cancel", to: "cancelled", label: `${PROPOSAL_KIND_LABELS.cancel}…`, disabled: null });
  return actions;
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

/** 実行待ちにする（ステップを確定する）ときの説明（AI の確定の確かめのカードと、行を実行待ちの見出しへ落としたときの確かめで同じ） */
export const CONFIRM_STEPS_NOTE = "実行のステップを確定して実行待ちにします（確定したあと、AI はステップを足すだけになります）。";

/** 人が実行待ちにする前の確かめ（状態のメニュー・行を実行待ちの見出しへ落としたときで同じ。確定すると実行待ちから検討中へは戻せないため） */
export function readyConfirmOf(task: Pick<TaskSummary, "steps_total">): { title: string; message: string } {
  return { title: "ステップを確定して実行待ちにしますか？", message: `${CONFIRM_STEPS_NOTE}実行のステップは ${task.steps_total} 個です。` };
}

/** 実行中で、ステップがあり全部にチェックが入っている（AI がレビュー待ちへ移していなければ「レビュー待ちにしますか？」の知らせを出す） */
export const allStepsChecked = (task: Pick<TaskSummary, "state" | "steps_total" | "steps_checked">): boolean =>
  task.state === "running" && task.steps_total > 0 && task.steps_checked >= task.steps_total;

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
