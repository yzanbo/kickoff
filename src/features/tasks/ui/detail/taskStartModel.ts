// 1 件の画面のボタン（調べる・実行する・続ける・レビューを頼む）のポップオーバーの計算: 見出し・頼む先のチャット・作業場所・ブランチの初めの名前・始めるボタンの名前・始める手順
import { formatTaskNumber, type TaskState } from "@shared/chat/chatTask";
import type { Chat } from "@shared/chat/types";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import { byActive } from "@/features/chat/ui";

/** 頼む先（チャットの ID か、新しいチャット） */
export type StartTarget = number | "new";
/** 作業場所（新しいワークツリーへ・いまのまま） */
export type StartPlace = "new_worktree" | "current";

/** 頼む先に選べるチャット（直につないだ・アーカイブしていないもの。最後に動いた順） */
export const startChatsOf = (chats: readonly Chat[]): Chat[] => chats.filter((c) => c.task?.link === "direct" && c.archived_at === null).sort(byActive);

/** 頼む先（選んでいない・選んだチャットが一覧から外れたら、いちばん最近動いたチャット。なければ新しいチャット） */
export function targetOf(picked: StartTarget | null, chats: readonly Chat[]): StartTarget {
  if (picked === "new") return "new";
  if (picked !== null && chats.some((c) => c.id === picked)) return picked;
  return chats[0]?.id ?? "new";
}

/** 作業場所の選び方（initial = 既定。blocked = 新しいワークツリーを選べない理由） */
export interface PlaceChoice {
  initial: StartPlace;
  blocked: string | null;
}

/**
 * 作業場所の選び方（選ばせないなら null）。選ばせるのは「実行する」で、Git の作業場所があるプロジェクトだけ（調べる・続ける・レビューは、いまのまま）。
 * 既定は新しいワークツリー。ただし頼む先のチャットがもうワークツリーにいれば、いまのまま。移せないチャット（moveBlock。作業中など）は、いまのままだけ
 */
export function placeChoiceOf(kind: TaskPromptKind, hasGitWorkplace: boolean, chat: Pick<Chat, "worktree_path"> | null, moveBlock: string | null): PlaceChoice | null {
  if (kind !== "execute" || !hasGitWorkplace) return null;
  if (moveBlock !== null) return { initial: "current", blocked: moveBlock };
  return { initial: chat?.worktree_path ? "current" : "new_worktree", blocked: null };
}

/** 作業場所（選ばせないなら、いまのまま。選べないものを選んでいたら、いまのまま） */
export function placeOf(picked: StartPlace | null, choice: PlaceChoice | null): StartPlace {
  if (choice === null || choice.blocked !== null) return "current";
  return picked ?? choice.initial;
}

/** ブランチの初めの名前（task/0063。もうワークツリーが使っていれば task/0063-2・-3…。直せる） */
export function taskBranchName(number: number, usedBranches: readonly (string | null)[]): string {
  const base = `task/${formatTaskNumber(number)}`;
  const used = new Set(usedBranches);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** 始めるボタンの名前（頼む先のチャットが作業中なら、送信待ちに入れる） */
export const startButtonLabel = (busy: boolean): string => (busy ? "送信待ちに入れる" : "始める");

/** ポップオーバーの見出し（レビューは「タスクのレビューを頼む」「タスクのレビューを続ける」・ほかは「タスクを調べる」など） */
export function startTitleOf(state: TaskState, label: string): string {
  if (state === "review_waiting") return "タスクのレビューを頼む";
  return state === "reviewing" ? "タスクのレビューを続ける" : `タスクを${label}`;
}

/** 始める手順（branch = 新しいワークツリーのブランチ。いまのままなら null） */
export type StartPlan = { kind: "new_chat"; text: string; branch: string | null } | { kind: "existing"; chatId: number; text: string; branch: string | null };

/** 始める手順（頼む文が空・新しいワークツリーのブランチが空なら始められない = null。前後の空白は除く） */
export function startPlanOf(target: StartTarget, place: StartPlace, branch: string, text: string): StartPlan | null {
  const body = text.trim();
  const name = place === "new_worktree" ? branch.trim() : null;
  if (body === "" || name === "") return null;
  return target === "new" ? { kind: "new_chat", text: body, branch: name } : { kind: "existing", chatId: target, text: body, branch: name };
}
