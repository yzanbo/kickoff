// 1 件の画面の「レビュー指摘」欄の計算: 見出しのレビュー完了回数・指摘件数、進行中/完了済みの回（新しい順）、旧レビュー資料、修正時の作業場所候補
import type { Chat } from "@shared/chat/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import { findingsInReview, standaloneFindings, type TaskReview, type TaskReviewFinding } from "@shared/tasks/reviews";
import type { TaskDetail, TaskSummary } from "@shared/tasks/types";
import { reviewedWorkplaceOf, taskWorktreeLabel, type ReviewedWorkplace, type StartTarget } from "./taskStartModel";

export interface ReviewHeaderSummary {
  /** 「レビュー完了 2 回」または旧資料のみの場合「レビュー完了回数の記録なし」 */
  completedLabel: string;
  /** 「未対応 1 / 全 3 件」または「指摘 0 件」 */
  findingLabel: string;
}

export interface ReviewRoundView {
  review: TaskReview;
  label: string;
  countLabel: string;
  findings: TaskReviewFinding[];
  defaultOpen: boolean;
}

export interface ReviewsView {
  active: { review: TaskReview; label: string; findings: TaskReviewFinding[] } | null;
  /** 完了した各回（新しい順） */
  completed: ReviewRoundView[];
  /** どのレビュー回にも紐づかない手動登録の指摘 */
  standalone: TaskReviewFinding[];
  /** 完了記録と機械的に対応づけない過去のレビュー資料（レビュー*.md） */
  legacyFiles: string[];
}

/** 「レビュー指摘」欄の見出しに出す累計と指摘件数（欄を閉じていても読める） */
export function reviewSectionSummaryOf(
  task: Pick<TaskSummary, "review_completed_count" | "open_findings_count" | "total_findings_count">,
  legacyFileCount: number,
): ReviewHeaderSummary {
  const completedLabel =
    task.review_completed_count > 0
      ? `レビュー完了 ${task.review_completed_count} 回`
      : legacyFileCount > 0
        ? "レビュー完了回数の記録なし"
        : "レビュー完了 0 回";
  const findingLabel =
    task.total_findings_count > 0 ? `未対応 ${task.open_findings_count} / 全 ${task.total_findings_count} 件` : "指摘 0 件";
  return { completedLabel, findingLabel };
}

/** 完了した回の指摘件数の表示（null = 記録なし、0 = 指摘なし、1 以上 = 指摘 N 件） */
export function reviewFindingCountLabel(count: number | null): string {
  if (count === null) return "指摘数: 記録なし";
  return count === 0 ? "指摘なし" : `指摘 ${count} 件`;
}

/** レビュー指摘欄の中身（進行中の回・完了済みの回（新しい順）・手動登録の指摘・過去のレビュー資料） */
export function reviewsViewOf(detail: Pick<TaskDetail, "reviews" | "findings">, legacyFiles: readonly string[]): ReviewsView {
  const activeReview = detail.reviews.find((r) => r.status === "in_progress") ?? null;
  const active = activeReview
    ? {
        review: activeReview,
        label: `${activeReview.review_number} 回目のレビュー中`,
        findings: findingsInReview(detail.findings, activeReview.review_number),
      }
    : null;
  const completed = detail.reviews
    .filter((r) => r.status === "completed")
    .sort((a, b) => b.review_number - a.review_number)
    .map((review, index): ReviewRoundView => ({
      review,
      label: `${review.review_number} 回目`,
      countLabel: reviewFindingCountLabel(review.finding_count),
      findings: findingsInReview(detail.findings, review.review_number),
      defaultOpen: active === null && index === 0,
    }));
  return {
    active,
    completed,
    standalone: standaloneFindings(detail.findings),
    legacyFiles: [...legacyFiles],
  };
}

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
