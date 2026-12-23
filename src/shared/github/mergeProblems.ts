// PR のマージを止めているものの判定を 1 つにする（GitHub の画面のマージの確認と、タスクの「GitHub」欄が同じ並びで読む。文はそれぞれの画面が持つ。純粋。テストは mergeProblems.test.ts）
import type { GitHubReviewDecision } from "./types";

/** マージを止めているもの（出す並び） */
export const MERGE_PROBLEMS = ["draft", "conflict", "ci_failed", "ci_pending", "changes_requested", "review_required"] as const;
export type MergeProblem = (typeof MERGE_PROBLEMS)[number];

/** 判定のもと（conflict は GitHub がまだ計算していなければ false で渡す。CI は 1 件でも落ちた・途中なら true） */
export interface MergeFacts {
  draft: boolean;
  conflict: boolean;
  ciFailed: boolean;
  ciPending: boolean;
  reviewDecision: GitHubReviewDecision | null;
}

/** 当てはまるものを、出す並びで返す */
export function mergeProblemsOf(facts: MergeFacts): MergeProblem[] {
  const hits: Record<MergeProblem, boolean> = {
    draft: facts.draft,
    conflict: facts.conflict,
    ci_failed: facts.ciFailed,
    ci_pending: facts.ciPending,
    changes_requested: facts.reviewDecision === "changes_requested",
    review_required: facts.reviewDecision === "review_required",
  };
  return MERGE_PROBLEMS.filter((p) => hits[p]);
}
