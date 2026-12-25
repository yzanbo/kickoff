// 1 件の画面の頼むボタンのポップオーバーの計算: 頼む先のチャットと行の状態の文・
// 作業場所（実行したワークツリー）・ブランチの初めの名前・始めるボタンの名前・始める手順
import type { TaskState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { ProviderStatus } from "@shared/ai/types";
import type { ProviderId } from "@shared/settings/types";
import { folderName } from "@shared/chat/workplaceBoundaries";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { NewWorktree } from "@shared/foundation/worktreeBase";
import { unusedBranch } from "@shared/foundation/worktreeBase";
import { taskBranchBase, type TaskBranchPrefixChoice } from "@shared/tasks/branches";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import type { TaskReview } from "@shared/tasks/reviews";
import type { StartPlace, StartTarget, TaskChatMove } from "@shared/tasks/startDraft";
import type { TaskDetail } from "@shared/tasks/types";
import type { ImplWorkplaceResolution } from "@shared/tasks/workplace";
import { byActive } from "@/features/chat/ui";

/** 頼む先に選べるチャット（直につないだ・アーカイブしていないもの。最後に動いた順） */
export const startChatsOf = (chats: readonly Chat[]): Chat[] => chats.filter((c) => c.task?.link === "direct" && c.archived_at === null).sort(byActive);

/** 頼む先の行に添える状態の文（自動の再開待ちのチャットは、状態の文の代わりに「自動の再開待ち」。あとで自動で再開して、作業が重なることがあるので見せる） */
export const chatStateTextOf = (chat: Pick<Chat, "failure_handling">, stateLabel: string): string => (chat.failure_handling === "awaiting_resume" ? "自動の再開待ち" : stateLabel);

/** 頼む先（選んでいない・選んだチャットが一覧から外れたら、いちばん最近動いたチャット。なければ新しいチャット） */
export function targetOf(picked: StartTarget | null, chats: readonly Chat[]): StartTarget {
  if (picked === "new") return "new";
  if (picked !== null && chats.some((c) => c.id === picked)) return picked;
  return chats[0]?.id ?? "new";
}

/** チャットに入っている、作業場所を移す予約（なければ null） */
export const chatMoveOf = (moves: readonly TaskChatMove[], chatId: number | null): TaskChatMove | null => moves.find((m) => m.chat_id === chatId) ?? null;

/** 頼んだ文が動くときのチャットの作業場所（予約があれば移す先。頼んだ文は予約の後ろに並び、移った先で動くため） */
export const placedAt = <T extends Pick<Chat, "worktree_path">>(chat: T, move: TaskChatMove | null): T => (move ? { ...chat, worktree_path: move.worktree_path } : chat);

/** 予約があるチャットに添える文（どこで動くか） */
export const moveNoteOf = (move: TaskChatMove): string => `予約の移動先: ${move.label}`;

/** もう予約があるチャットを、別の場所へ移せない理由（予約は 1 つのチャットに 1 件だけ） */
const ALREADY_MOVING = "作業場所を移す予約がもうあります";

/** ［作業場所］の行 1 つ */
export interface PlaceOption {
  place: StartPlace;
  label: string;
  /** 名前の下に添える小さい文（なければ null） */
  note: string | null;
  /** 選べない理由（選べれば null） */
  blocked: string | null;
  /** いまあるワークツリーで始める行の、そのフォルダ（ほかは null） */
  worktreePath: string | null;
}

/** 作業場所の選び方（options = 上から並べる行・initial = 既定。既定はいつも選べる行） */
export interface PlaceChoice {
  options: readonly PlaceOption[];
  initial: StartPlace;
}

/** 新しいワークツリーの行（blocked = 選べない理由） */
const newWorktreeOption = (blocked: string | null): PlaceOption => ({ place: "new_worktree", label: "新しいワークツリー", note: null, blocked, worktreePath: null });
/** 作業場所を変えずに始める行（新しいチャットなら本体） */
const currentOption = (label: string, note: string | null): PlaceOption => ({ place: "current", label, note, blocked: null, worktreePath: null });
/** 頼むときに使う、いまあるワークツリー（フォルダとブランチ） */
export type StartWorktree = Pick<GitWorktree, "path" | "branch">;

/** いまあるワークツリーで始める行 */
const worktreeOption = (label: string, w: StartWorktree, blocked: string | null): PlaceOption => ({
  place: "task_worktree",
  label,
  note: taskWorktreeLabel(w),
  blocked,
  worktreePath: w.path,
});

/**
 * このタスクを実行したチャットのワークツリー（直につないだチャットのうち、ワークツリーで動いていたいちばん最近のもの。アーカイブしたものも数える）。
 * そのワークツリーがもうない・選べない（片付けられる・作業するフォルダがない）・ワークツリーのチャットがないなら null
 */
export function taskWorktreeOf(chats: readonly Chat[], worktrees: readonly GitWorktree[] | undefined): GitWorktree | null {
  const ran = chats.filter((c) => c.task?.link === "direct" && c.worktree_path).sort(byActive)[0];
  const found = ran ? worktrees?.find((w) => w.path === ran.worktree_path) : undefined;
  return found && !found.main && !found.prunable && !found.folder_missing ? found : null;
}

/** レビュー対象になった作業場所の解決結果（修正開始時の既定の作業場所を決める） */
export type ReviewedWorkplace =
  | { kind: "loading" }
  | { kind: "worktree"; worktree: GitWorktree }
  | { kind: "main" }
  | { kind: "unavailable"; missingPath: string }
  | { kind: "unknown" };

/** 完了した最新レビューの作業場所が、いまのワークツリー一覧で使えるか調べる */
export function reviewedWorkplaceOf(reviews: readonly TaskReview[], worktrees: readonly GitWorktree[] | undefined): ReviewedWorkplace {
  // 直すのは実装後レビューの指摘なので、作業場所も実装後レビューの記録から（仕様レビューは作業場所を記録しない）
  const latest = reviews.filter((r) => r.side === "impl" && r.status === "completed").at(-1);
  if (!latest || latest.workplace_kind === null) return { kind: "unknown" };
  if (latest.workplace_kind === "main") return { kind: "main" };
  const target = latest.worktree_path;
  if (!target) return { kind: "unknown" };
  if (worktrees === undefined) return { kind: "loading" };
  const found = worktrees.find((w) => w.path === target);
  if (found && !found.main && !found.prunable && !found.folder_missing) return { kind: "worktree", worktree: found };
  return { kind: "unavailable", missingPath: target };
}

/**
 * 作業場所の選び方を決める頼み方（実装後レビュー修正中の［続ける］は、直しを始めたときと同じく、実装後レビューをした作業場所を既定にする。
 * 送る文は続けるでも、直しの作業場所はレビューした作業場所なので）
 */
export const placeKindOf = (state: TaskState, kind: TaskPromptKind): TaskPromptKind => (state === "impl_review_fixing" ? "review_fix" : kind);

/** 前に実装したワークツリー（記録があって、いまも使えるもの。つないだチャットから推した場所は、実装のある所とは限らないので使わない） */
const implWorktreeOf = (impl: ImplWorkplaceResolution): StartWorktree | null =>
  impl.kind === "worktree" && impl.recorded ? { path: impl.worktree_path, branch: impl.branch } : null;

/**
 * 頼むときに使う既存のワークツリー（なければ null）。実行するは前に実装したワークツリー（コアが確かめた記録なので、画面のワークツリーの一覧を待たない）、
 * 直しはレビューした（なければ実行した）ワークツリー（本体でレビューしていれば、古い実行ワークツリーへ戻さず本体にする）
 */
export function startTaskWorktreeOf(
  kind: TaskPromptKind,
  { reviews, chats, impl_workplace }: Pick<TaskDetail, "reviews" | "chats" | "impl_workplace">,
  worktrees: readonly GitWorktree[] | undefined,
): StartWorktree | null {
  if (kind === "execute") return implWorktreeOf(impl_workplace);
  if (kind !== "review_fix") return null;
  const reviewed = reviewedWorkplaceOf(reviews, worktrees);
  if (reviewed.kind === "worktree") return reviewed.worktree;
  if (reviewed.kind === "main") return null;
  return taskWorktreeOf(chats, worktrees);
}

/** ワークツリーの呼び名（フォルダの名前とブランチ） */
export const taskWorktreeLabel = (w: StartWorktree): string => (w.branch ? `${folderName(w.path)} · ${w.branch}` : folderName(w.path));

/**
 * ［実行する］の作業場所。既定は、前に実装したワークツリー（impl）があればそこ（まだ取り込んでいない実装は、そこにしかないため）、なければ新しいワークツリー。
 * 頼む先のチャットがもうそこにいれば（impl がなければ、どこかのワークツリーにいれば）いまのまま。移せないチャット（moveBlock。もう移す予約があるなど）は
 * いまのままだけを選べ、ほかの行は理由と一緒に見せる。もうそこにいるかを先に見るのは、そこで動くチャットに「前の実装がない場所で始まる」と出さないため
 */
function executePlaceOf(chat: Pick<Chat, "worktree_path"> | null, moveBlock: string | null, impl: StartWorktree | null, moveNote: string | null): PlaceChoice {
  if (impl === null || chat?.worktree_path === impl.path) {
    return {
      options: [newWorktreeOption(moveBlock), currentOption("いまのまま", moveNote)],
      initial: moveBlock !== null || chat?.worktree_path ? "current" : "new_worktree",
    };
  }
  const lost = moveBlock === null ? null : "前の実装がない場所で始まり、実装した作業場所の記録もそこに変わります";
  const note = [moveNote, lost].filter((n) => n !== null).join("。");
  return {
    options: [worktreeOption("前に実装したワークツリー", impl, moveBlock), newWorktreeOption(moveBlock), currentOption("いまのまま", note === "" ? null : note)],
    initial: moveBlock === null ? "task_worktree" : "current",
  };
}

/**
 * 作業場所の選び方（選ばせないなら null）。
 * - 実行する: Git の作業場所があるプロジェクトだけ（executePlaceOf）
 * - 直し: 新しいチャットで頼み、実行したチャットのワークツリー（taskWorktree）があるときだけ。既定はそこ（本体では実行した変更が見えない）。
 *   新しいワークツリーは選ばせない（はじめの元が本体のブランチで、やはり変更が見えない）。いまあるチャットは、そのチャットの作業場所のまま
 * - 仕様側（仕様レビュー開始・仕様修正開始）・設計を頼む・続けるは、いまのまま（新しいチャットなら本体）
 * move は、チャットにもう入っている移す予約（あれば「いまのまま」だけを選べ、移す先を添える）
 */
export function placeChoiceOf(
  kind: TaskPromptKind,
  hasGitWorkplace: boolean,
  chat: Pick<Chat, "worktree_path"> | null,
  moveBlock: string | null,
  taskWorktree: StartWorktree | null = null,
  move: TaskChatMove | null = null,
): PlaceChoice | null {
  if (kind === "review") return null;
  if (kind === "review_fix") {
    if (chat !== null || taskWorktree === null) return null;
    return {
      options: [worktreeOption("実行したチャットのワークツリー", taskWorktree, null), currentOption("本体", "実行した変更が見えないことがあります")],
      initial: "task_worktree",
    };
  }
  return kind === "execute" && hasGitWorkplace
    ? executePlaceOf(chat && placedAt(chat, move), moveBlock ?? (move && ALREADY_MOVING), taskWorktree, move && moveNoteOf(move))
    : null;
}

/**
 * 設定が「新しいワークツリーで始める」で、いまの場所でほかのチャットが作業中のときの選び方: 新しいワークツリーを初めに選ぶ。
 * 前に実装したワークツリーがあれば変えない（まだ取り込んでいない実装は、そこにしかないため）
 */
export function awayFromBusy(choice: PlaceChoice, taskWorktree: StartWorktree | null): PlaceChoice {
  const free = choice.options.some((o) => o.place === "new_worktree" && o.blocked === null);
  return taskWorktree === null && choice.initial === "current" && free ? { ...choice, initial: "new_worktree" } : choice;
}

/** 作業場所（選ばせないなら、いまのまま。選んでいない・選べない行や一覧にない行を選んでいたら、既定） */
export function placeOf(picked: StartPlace | null, choice: PlaceChoice | null): StartPlace {
  if (choice === null) return "current";
  return choice.options.find((o) => o.place === picked && o.blocked === null)?.place ?? choice.initial;
}

/** ブランチの初めの名前（task/0063 など指定の接頭辞付き。もう使っていれば -2・-3…） */
export const taskBranchName = (number: number, usedBranches: readonly (string | null)[], prefix: TaskBranchPrefixChoice = "task/"): string =>
  unusedBranch(taskBranchBase(number, prefix), usedBranches);

/**
 * ブランチの名前の案を聞く AI（チャットの名前を付けるときと同じく、動かすチャットの AI。新しいチャットならプロジェクトの AI）。
 * 聞けるかはコアの状態（/api/providers の capabilities の "ask"。コアの canAsk と同じ値。対応予定・試験の設定がない AI は入らない）で決める。
 * プロジェクト・AI の状態をまだ読んでいない・聞けない AI なら null（ボタンを出さない）
 */
export function branchAskProviderOf(chat: Pick<Chat, "provider"> | null, projectProvider: ProviderId | undefined, statuses: readonly ProviderStatus[] | undefined): ProviderId | null {
  const provider = chat?.provider ?? projectProvider;
  const status = provider === undefined ? undefined : statuses?.find((s) => s.id === provider);
  return provider !== undefined && status?.capabilities.includes("ask") === true ? provider : null;
}

/** 始めるボタンの名前（busy = 頼む先のチャットが作業中か、移す予約を待っている・moves = 作業場所を移してから頼む） */
export const startButtonLabel = (busy: boolean, moves = false): string => (!busy ? "始める" : moves ? "予約する" : "送信待ちに入れる");

/** 始める前に移す・動かす作業場所（newWorktree = 新しく作るワークツリー・worktreePath = いまあるワークツリーのフォルダ。どちらも null なら、いまのまま・本体） */
export interface StartAt {
  newWorktree: NewWorktree | null;
  worktreePath: string | null;
}

/** 始める手順 */
export type StartPlan = ({ kind: "new_chat"; text: string } | { kind: "existing"; chatId: number; text: string }) & StartAt;

/** 始める手順（頼む文が空・新しいワークツリーを選んでいて、作るもの newWorktree が決まっていないなら始められない = null。文の前後の空白は除く） */
export function startPlanOf(target: StartTarget, place: StartPlace, newWorktree: NewWorktree | null, text: string, choice: PlaceChoice | null = null): StartPlan | null {
  const body = text.trim();
  const makes = place === "new_worktree";
  if (body === "" || (makes && newWorktree === null)) return null;
  const at: StartAt = { newWorktree: makes ? newWorktree : null, worktreePath: choice?.options.find((o) => o.place === place)?.worktreePath ?? null };
  return target === "new" ? { kind: "new_chat", text: body, ...at } : { kind: "existing", chatId: target, text: body, ...at };
}
