// タスクの状態を移す操作の一覧（状態のバッジ・一覧の右クリックの「状態を移す」）と、ロック中に移せない理由・確かめの文・完了・取消に添える選び
import { hasStateHeads, TASK_PHASE_LABELS, TASK_STATE_LABELS, TASK_STATES, taskPhaseOf, taskTitle, type TaskPhase, type TaskState } from "@shared/chat/chatTask";
import { ARCHIVED_EXPIRY_NOTE } from "@shared/chat/expiry";
import { pinnedIncludedNote } from "@shared/chat/family";
import type { Chat } from "@shared/chat/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import { handMoveBlockReason, reviewExitActionsOf } from "@shared/tasks/flow";
import { lockChatLabel, lockMoveNotice, type TaskLock } from "@shared/tasks/lock";
import { reviewingSideOf } from "@shared/tasks/reviews";
import { PROPOSAL_KIND_LABELS, type TaskMoveVia, type TaskSummary } from "@shared/tasks/types";

/** move = ほかの状態へ移す・done = 完了へ（確かめる）・cancel = 取消へ（理由を聞く） */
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
  /** いまの状態の項目か（メニューで ✓ を付ける。押せない。レビュー中の 2 つと、ほかの所で作る操作は省く） */
  current?: boolean;
}

/** いまの状態の項目を押せない理由（乗せたときに出す） */
const CURRENT_STATE_NOTE = "いまの状態です";

/** stateActionsOf・stateMenuOf・stateDropOf で参照するタスクの最小項目（lock は移す操作の一覧を変えず、メニューとドラッグを止めるのに使う） */
export type StateActionTask = Pick<TaskSummary, "state" | "review_started" | "review_back_state" | "lock">;

/**
 * 人が移す操作（16 個をいつも全部、流れの順に）。どこへでも移せるので、言葉は前の状態でも「〇〇にする」にそろえ、確かめを出す完了・取消だけ「…」を付ける。
 * いまの状態は current（押せない）、AI の番（青）の状態は押せない（handMoveBlockReason。コアと同じ）。ステップの確定は実装中・修正中へ入ったときにコアがするので、
 * 仕様作成から実装待ちへもそのまま移す。レビュー中は「レビューを終えて、確認にする」と「レビューを中断して、戻す」だけ（flow.ts の reviewExitActionsOf。コアも同じ決まりで断る）
 */
export function stateActionsOf(task: StateActionTask): StateAction[] {
  const exits = reviewExitActionsOf(task);
  if (exits !== null) return exits.map((a): StateAction => ({ kind: "move", to: a.to, label: a.label, disabled: null, via: a.via }));
  return TASK_STATES.map((to): StateAction => {
    const current = to === task.state;
    const disabled = current ? CURRENT_STATE_NOTE : handMoveBlockReason(to);
    if (to === "done") return { kind: "done", to, label: `${PROPOSAL_KIND_LABELS.done}…`, disabled, current };
    if (to === "cancelled") return { kind: "cancel", to, label: `${PROPOSAL_KIND_LABELS.cancel}…`, disabled, current };
    return { kind: "move", to, label: `${TASK_STATE_LABELS[to]}にする`, disabled, current };
  });
}

/** 状態のメニューの組（label = 大グループの小見出し。null は見出しなしで、前の組との間に線を引く） */
export interface StateMenuGroup {
  label: string | null;
  actions: StateAction[];
}

/** メニューの組の見出し（状態が 1 つの大グループ（完了・取消）は、見出しが項目と同じ言葉になるので付けない） */
const menuHeadOf = (phase: TaskPhase): string | null => (hasStateHeads(phase) ? TASK_PHASE_LABELS[phase] : null);

/** 移す操作を大グループごとの組に分ける（見出しのない大グループが続けば 1 つの組にまとめる = 完了・取消） */
function phaseGroupsOf(actions: readonly StateAction[]): StateMenuGroup[] {
  const groups: { phase: TaskPhase; group: StateMenuGroup }[] = [];
  for (const action of actions) {
    const phase = taskPhaseOf(action.to);
    const label = menuHeadOf(phase);
    const last = groups.at(-1);
    if (last && (last.phase === phase || (label === null && last.group.label === null))) last.group.actions.push(action);
    else groups.push({ phase, group: { label, actions: [action] } });
  }
  return groups.map((g) => g.group);
}

/**
 * 人が状態を移せない理由（ロック中は作業中のチャットの知らせ。ロックしていなければ null）。状態のメニュー・一覧のドラッグ・1 件の画面の知らせのボタンで同じ文を出す。
 * 移す操作の一覧（stateActionsOf）はロックで空にしない（知らせのボタンも、その一覧から移す先を引いて押せないボタンを出すため）
 */
export const moveLockOf = (task: Pick<TaskSummary, "lock">): string | null => (task.lock === null ? null : lockMoveNotice(task.lock));

/** ロックしているチャットを開くボタン（chatId = 開くチャット・label = ボタンの文） */
export interface LockChatOpen {
  chatId: number;
  label: string;
}

/**
 * ロックの知らせに添える「チャット「名前」を開く」（状態のメニュー・頼むボタンの行・片付けの知らせ）。知らせの名前は省いた文なので、子孫のチャット・
 * つないでいないチャット・同じ名前の多いチャットは名前だけでは探せない。ID で開いて、止める・答える・送信待ちから消す所へすぐ行けるようにする
 */
export const lockChatOpenOf = (lock: TaskLock): LockChatOpen => ({ chatId: lock.chat_id, label: `${lockChatLabel(lock)}を開く` });

/** 状態のメニューの中身（locked = 押せない知らせの文と、ロックしているチャットを開く項目だけを出す・actions = 移す操作を組ごとに並べる） */
export type StateMenu = { kind: "locked"; notice: string; open: LockChatOpen } | { kind: "actions"; groups: StateMenuGroup[] };

/**
 * 状態のメニュー（1 件の画面の状態のチップ・一覧の行の右クリックの「状態を移す」）の中身。16 個を大グループの小見出しで区切る（レビュー中の 2 つは見出しなしの 1 組）。
 * ロック中は移す項目を出さずに知らせの文と、ロックしているチャットを開く項目だけにする（コアがどの移し方も断るので、レビュー中の「終えて確認にする」
 * 「中断して戻す」も出さない）
 */
export function stateMenuOf(task: StateActionTask): StateMenu {
  if (task.lock !== null) return { kind: "locked", notice: lockMoveNotice(task.lock), open: lockChatOpenOf(task.lock) };
  const actions = stateActionsOf(task);
  return { kind: "actions", groups: reviewingSideOf(task.state) !== null ? [{ label: null, actions }] : phaseGroupsOf(actions) };
}

/** 人が完了にする前の確かめの見出し（添え書きはない。完了は知らせも出さないので、チェックのないステップが残っていてもそのまま完了にできる） */
export const doneConfirmTitle = (task: Pick<TaskSummary, "number" | "name">): string => `「${taskTitle(task)}」を完了にしますか？`;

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

/** 完了・取消にするときに添える選び（人のダイアログ）。openChats: アーカイブしていないタスクのチャットの数・pinnedChats: そのうち固定しているもの */
export interface ClosingChoices {
  openChats: number;
  pinnedChats: number;
  worktrees: GitWorktree[];
}

export const NO_CLOSING_CHOICES: ClosingChoices = { openChats: 0, pinnedChats: 0, worktrees: [] };

export const closingChoicesOf = (chats: readonly Pick<Chat, "archived_at" | "pinned" | "worktree_path">[], worktrees: readonly GitWorktree[] | undefined): ClosingChoices => ({
  openChats: openChatCount(chats),
  pinnedChats: chats.filter((c) => c.archived_at === null && c.pinned).length,
  worktrees: remainingWorktrees(chats, worktrees),
});

/** 人の完了・取消のダイアログと片付けの知らせで同じチェックの文 */
export const ARCHIVE_CHATS_LABEL = "つないだチャットもアーカイブする";

/** 「つないだチャットもアーカイブする」の添え書き（アーカイブはコアが作業中のチャットを除いて行う） */
export const archiveChatsHelp = ({ openChats, pinnedChats }: Pick<ClosingChoices, "openChats" | "pinnedChats">): string =>
  `タスクのチャット ${openChats} 件（作業中のものはアーカイブしません）。${pinnedChats > 0 ? pinnedIncludedNote(pinnedChats) : ""}${ARCHIVED_EXPIRY_NOTE}`;

/**
 * 人の完了・取消のダイアログのチェック（どれもはじめは外れている）: チャットがあれば「つないだチャットもアーカイブする」、
 * 残っているワークツリーごとに「続けてワークツリー「…」を消す」（ダイアログにボタンを置けないので、変えたあといつものワークツリーを消すダイアログを出す）。
 * done: 完了にする（でなければ取消にする）
 */
export function closingChecksOf(c: ClosingChoices, labelOf: (w: GitWorktree) => string, done: boolean): { label: string; help: () => string }[] {
  const after = `${done ? "完了" : "取消"}にしたあと、ワークツリーを消すダイアログを出します`;
  return [
    ...(c.openChats > 0 ? [{ label: ARCHIVE_CHATS_LABEL, help: () => archiveChatsHelp(c) }] : []),
    ...c.worktrees.map((w) => ({ label: `続けてワークツリー「${labelOf(w)}」を消す`, help: () => after })),
  ];
}

/** ダイアログのチェックの状態（closingChecksOf の順）から、選んだもの */
export function closingPicksOf(c: ClosingChoices, checked: readonly boolean[]): { archive: boolean; worktrees: GitWorktree[] } {
  const first = c.openChats > 0 ? 1 : 0;
  return { archive: first === 1 && checked[0] === true, worktrees: c.worktrees.filter((_, i) => checked[first + i] === true) };
}
