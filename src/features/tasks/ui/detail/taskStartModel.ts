// 1 件の画面の頼むボタンの行（並びと見出しは @shared/tasks/startButtons）と押せない理由、ポップオーバーの計算: 頼む先のチャットと行の状態の文・
// 作業場所（実行したワークツリー）・ブランチの初めの名前・始めるボタンの名前・始める手順
import type { TaskState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { ProviderStatus } from "@shared/ai/types";
import type { ProviderId } from "@shared/settings/types";
import { folderName } from "@shared/chat/workplaceBoundaries";
import type { GitWorktree } from "@shared/foundation/workplace";
import { taskBranchBase, unusedBranch, type TaskBranchPrefixChoice } from "@shared/tasks/branches";
import { lockAskNotice, type TaskLock } from "@shared/tasks/lock";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import type { TaskReview } from "@shared/tasks/reviews";
import { startButtonsOf, type StartButton } from "@shared/tasks/startButtons";
import { byActive } from "@/features/chat/ui";
import { lockChatOpenOf, type LockChatOpen } from "@/features/tasks/ui/taskStateModel";

/** 頼むボタンの行（見出しの下の右端）に出すもの。lockChat = ロック中に頼むボタンの前に出す、ロックしているチャットを開くボタン */
export interface StartRow {
  buttons: readonly StartButton[];
  lockChat: LockChatOpen | null;
}

/**
 * 頼むボタンの行の中身（どちらもなければ null で、行を出さない）。ロック中は、頼むボタンのない青の状態（ステップ作成）でも、ロックしているチャットを
 * 開くボタンだけの行を出す（状態のメニューを開かなくても、作業中のチャットへ行けるように）
 */
export function startRowOf(state: TaskState, lock: TaskLock | null): StartRow | null {
  const buttons = startButtonsOf(state);
  if (buttons.length === 0 && lock === null) return null;
  return { buttons, lockChat: lock === null ? null : lockChatOpenOf(lock) };
}

/**
 * 頼むボタンを押せない理由（ロック中は頼むときの知らせ。押せれば null）。ロックがあるのは AI の番（青）の状態だけなので、止まるのは［続ける］。
 * ポップオーバーを開いているあいだは押せなくしない（開いたあとにロックがかかっても、開いているポップオーバーと始めている流れをそのままにする。
 * 始めればコアが断り、フォームに理由が出る）
 */
export const startLockOf = (lock: TaskLock | null, open: boolean): string | null => (lock === null || open ? null : lockAskNotice(lock));

/** 頼む先（チャットの ID か、新しいチャット） */
export type StartTarget = number | "new";
/** 作業場所（新しいワークツリーへ・実行したチャットのワークツリーで・いまのまま（新しいチャットなら本体）） */
export type StartPlace = "new_worktree" | "task_worktree" | "current";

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

/**
 * 作業場所の選び方（initial = 既定）。new_worktree = 新しいワークツリーか、いまのまま（blocked = 新しいワークツリーを選べない理由）。
 * task_worktree = 実行したチャットのワークツリー（worktree）か本体
 */
export type PlaceChoice = { kind: "new_worktree"; initial: StartPlace; blocked: string | null } | { kind: "task_worktree"; initial: StartPlace; blocked: null; worktree: GitWorktree };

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

/** 頼むときに使う既存のワークツリー（review_fix で本体レビュー済みなら、古い実行ワークツリーへ戻さず本体にする） */
export function startTaskWorktreeOf(
  kind: TaskPromptKind,
  reviews: readonly TaskReview[],
  chats: readonly Chat[],
  worktrees: readonly GitWorktree[] | undefined,
): GitWorktree | null {
  if (kind !== "review_fix") return taskWorktreeOf(chats, worktrees);
  const reviewed = reviewedWorkplaceOf(reviews, worktrees);
  if (reviewed.kind === "worktree") return reviewed.worktree;
  if (reviewed.kind === "main") return null;
  return taskWorktreeOf(chats, worktrees);
}

/** 実行したワークツリーの呼び名（フォルダの名前とブランチ） */
export const taskWorktreeLabel = (w: GitWorktree): string => (w.branch ? `${folderName(w.path)} · ${w.branch}` : folderName(w.path));

/**
 * 作業場所の選び方（選ばせないなら null）。
 * - 実行する: Git の作業場所があるプロジェクトだけ。既定は新しいワークツリー。ただし頼む先のチャットがもうワークツリーにいれば、いまのまま。
 *   移せないチャット（moveBlock。作業中など）は、いまのままだけ
 * - レビュー: 新しいチャットで頼み、実行したチャットのワークツリー（taskWorktree）があるときだけ。既定はそこ（本体では実行した変更が見えない）。
 *   新しいワークツリーは選ばせない（本体のいまのコミットから作るので、やはり変更が見えない）。いまあるチャットは、そのチャットの作業場所のまま
 * - 仕様側（仕様レビュー開始・仕様修正開始）・続けるは、いまのまま（新しいチャットなら本体）
 */
export function placeChoiceOf(
  kind: TaskPromptKind,
  hasGitWorkplace: boolean,
  chat: Pick<Chat, "worktree_path"> | null,
  moveBlock: string | null,
  taskWorktree: GitWorktree | null = null,
): PlaceChoice | null {
  if (kind === "review") return null;
  if (kind === "review_fix") {
    return chat === null && taskWorktree !== null ? { kind: "task_worktree", initial: "task_worktree", blocked: null, worktree: taskWorktree } : null;
  }
  if (kind !== "execute" || !hasGitWorkplace) return null;
  if (moveBlock !== null) return { kind: "new_worktree", initial: "current", blocked: moveBlock };
  return { kind: "new_worktree", initial: chat?.worktree_path ? "current" : "new_worktree", blocked: null };
}

/** 作業場所（選ばせないなら、いまのまま。選べないもの・ほかの選び方のものを選んでいたら、いまのまま・既定） */
export function placeOf(picked: StartPlace | null, choice: PlaceChoice | null): StartPlace {
  if (choice === null || choice.blocked !== null) return "current";
  if (picked === null || picked === (choice.kind === "new_worktree" ? "task_worktree" : "new_worktree")) return choice.initial;
  return picked;
}

/** ブランチの初めの名前（task/0063 など指定の接頭辞付き。もうワークツリーが使っていれば -2・-3…） */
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

/** 始めるボタンの名前（頼む先のチャットが作業中なら、送信待ちに入れる） */
export const startButtonLabel = (busy: boolean): string => (busy ? "送信待ちに入れる" : "始める");

/**
 * 始める手順（branch = 新しいワークツリーのブランチ。worktreePath = 新しいチャットを動かす、いまあるワークツリーのフォルダ。どちらも null なら、いまのまま・本体）
 */
export type StartPlan = { kind: "new_chat"; text: string; branch: string | null; worktreePath: string | null } | { kind: "existing"; chatId: number; text: string; branch: string | null };

/**
 * 始める手順（頼む文が空・新しいワークツリーのブランチが空なら始められない = null。前後の空白は除く）。
 * 実行したワークツリーで動かすのは新しいチャットだけ（choice の worktree。いまあるチャットは選ばせないので来ない）
 */
export function startPlanOf(target: StartTarget, place: StartPlace, branch: string, text: string, choice: PlaceChoice | null = null): StartPlan | null {
  const body = text.trim();
  const name = place === "new_worktree" ? branch.trim() : null;
  if (body === "" || name === "") return null;
  if (target !== "new") return { kind: "existing", chatId: target, text: body, branch: name };
  const worktreePath = place === "task_worktree" && choice?.kind === "task_worktree" ? choice.worktree.path : null;
  return { kind: "new_chat", text: body, branch: name, worktreePath };
}
