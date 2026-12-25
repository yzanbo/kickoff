// 実装後レビューの指摘を直す作業場所の計算: 候補と既定（レビューした場所）・既定の送信先・選んだチャットの場所が違うときの案内
import type { Chat } from "@shared/chat/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { TaskReview } from "@shared/tasks/reviews";
import type { StartTarget } from "@shared/tasks/startDraft";
import { reviewedWorkplaceOf, taskWorktreeLabel, type ReviewedWorkplace } from "./taskStartModel";

/** レビュー指摘修正の作業場所の候補と既定値（レビュー時の作業場所が使えるなら既定、使えない/不明なら利用者が選ぶ） */
export interface FixWorkplaceState {
  reviewed: ReviewedWorkplace;
  /** 利用可能なワークツリー（本体・削除候補・フォルダ欠損を除く） */
  availableWorktrees: GitWorktree[];
  /** 既定で選ぶ作業場所（"main" またはワークツリーのパス。要選択・読み込み中なら null） */
  defaultPath: string | null;
  /** 作業場所が使えない・不明なときの案内文（使える・読み込み中なら null） */
  notice: string | null;
  /** ワークツリー一覧の読み込み待ち中か */
  loading: boolean;
}

export function fixWorkplaceStateOf(reviews: readonly TaskReview[], worktrees: readonly GitWorktree[] | undefined): FixWorkplaceState {
  const reviewed = reviewedWorkplaceOf(reviews, worktrees);
  if (reviewed.kind === "loading" || (reviewed.kind === "unknown" && worktrees === undefined)) {
    return { reviewed, availableWorktrees: [], defaultPath: null, notice: null, loading: true };
  }
  const availableWorktrees = (worktrees ?? []).filter((w) => !w.main && !w.prunable && !w.folder_missing);
  if (reviewed.kind === "worktree") {
    return { reviewed, availableWorktrees, defaultPath: reviewed.worktree.path, notice: null, loading: false };
  }
  if (reviewed.kind === "main") {
    return { reviewed, availableWorktrees, defaultPath: "main", notice: null, loading: false };
  }
  if (reviewed.kind === "unavailable") {
    return {
      reviewed,
      availableWorktrees,
      defaultPath: availableWorktrees.length === 0 ? "main" : null,
      notice: `レビュー時の作業場所（${reviewed.missingPath}）が使えないため、修正先の作業場所を選んでください。`,
      loading: false,
    };
  }
  return {
    reviewed,
    availableWorktrees,
    defaultPath: availableWorktrees.length === 0 ? "main" : null,
    notice: availableWorktrees.length > 0 ? "レビュー時の作業場所が記録されていないため、修正先の作業場所を選んでください。" : null,
    loading: false,
  };
}

/** 実装後レビュー確認から修正を始めるときの既定の送信先（レビュー時の作業場所と一致する直結チャットがあればそれ、なければ新しいチャット） */
export function fixTargetOf(picked: StartTarget | null, chats: readonly Chat[], wpState: FixWorkplaceState): StartTarget {
  if (picked === "new") return "new";
  if (picked !== null && chats.some((c) => c.id === picked)) return picked;
  if (wpState.loading) return "new";
  const { reviewed, availableWorktrees } = wpState;
  if (reviewed.kind === "worktree") {
    return chats.find((c) => c.worktree_path === reviewed.worktree.path)?.id ?? "new";
  }
  if (reviewed.kind === "main") {
    return chats.find((c) => c.worktree_path === null)?.id ?? "new";
  }
  if (reviewed.kind === "unavailable") return "new";
  return availableWorktrees.length > 0 ? "new" : (chats[0]?.id ?? "new");
}

/** 既存チャットを選んだとき、レビュー時の作業場所と異なる・不明・使えない場合に出す案内文 */
export function fixChatWorkplaceNoticeOf(chat: Pick<Chat, "worktree_path"> | null, wpState: FixWorkplaceState): string | null {
  if (!chat || wpState.loading) return null;
  const { reviewed, availableWorktrees, notice } = wpState;
  if (reviewed.kind === "worktree") {
    return chat.worktree_path === reviewed.worktree.path
      ? null
      : `このチャットはレビュー時の作業場所（${taskWorktreeLabel(reviewed.worktree)}）とは別の作業場所で動きます。`;
  }
  if (reviewed.kind === "main") {
    return chat.worktree_path === null ? null : "このチャットはワークツリーで動きます（レビュー時の作業場所は本体です）。";
  }
  if (reviewed.kind === "unavailable") return notice;
  return availableWorktrees.length > 0
    ? "レビュー時の作業場所が記録されていないため、このチャットの作業場所で修正します。別の場所で直す場合は「新しいチャットで始める」から選べます。"
    : null;
}
