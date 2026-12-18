// 旧控えからのレビュー履歴の復元と、控えから戻すレビュー・指摘の型
import type { TaskState } from "@shared/chat/chatTask";
import type { FindingEntryKind, FindingStatus, ReviewStatus, ReviewWorkplaceKind } from "@shared/tasks/reviews";
import type { Actor } from "@shared/tasks/types";
import type { StateChange } from "./records";

/** 控えから戻すレビューの回 */
export interface RestoredReview {
  review_number: number;
  impl_round: number;
  status: ReviewStatus;
  workplace_kind: ReviewWorkplaceKind | null;
  worktree_path: string | null;
  finding_count: number | null;
  started_at: string;
  completed_at: string | null;
}

/** 控えから戻す指摘の経緯 */
export interface RestoredFindingEntry {
  review_number: number | null;
  kind: FindingEntryKind;
  note: string | null;
  actor: Actor;
  created_at: string;
}

/** 控えから戻す指摘 */
export interface RestoredFinding {
  first_review_number: number | null;
  title: string;
  body: string;
  evidence: string | null;
  status: FindingStatus;
  resolution: string | null;
  selected_for_fix: boolean;
  created_by: Actor;
  updated_by: Actor;
  created_at: string;
  updated_at: string;
  entries: readonly RestoredFindingEntry[];
}

/**
 * 旧控え（reviews を持たない控え）の history から完了したレビューの回を復元する（history は読むときにいまの状態へ割り当て済み。legacyStates.ts）。
 * 移行 SQL（TASKS_SCHEMA_V21）と同じく実装後レビュー中 → 実装後レビュー確認を 1 回とし、指摘数・作業場所は null。
 * 旧控えの回は、取消のほかから仕様作成（古い検討中）へ戻るたびに増えていた。取り込み時点の状態が実装後レビュー中なら進行中の回を 1 つ足す（完了回数は増やさない）
 */
export function deriveLegacyReviews(history: readonly StateChange[], currentRound: number, state: TaskState, stateChangedAt: string): RestoredReview[] {
  const out: RestoredReview[] = [];
  let round = 1;
  for (const h of history) {
    if (h.to === "spec_writing" && h.from !== "cancelled") round = Math.min(currentRound, round + 1);
    if (h.from === "impl_reviewing" && h.to === "impl_review_checking") {
      out.push({
        review_number: out.length + 1,
        impl_round: round,
        status: "completed",
        workplace_kind: null,
        worktree_path: null,
        finding_count: null,
        started_at: h.at,
        completed_at: h.at,
      });
    }
  }
  if (state === "impl_reviewing") {
    out.push({
      review_number: out.length + 1,
      impl_round: currentRound,
      status: "in_progress",
      workplace_kind: null,
      worktree_path: null,
      finding_count: null,
      started_at: stateChangedAt,
      completed_at: null,
    });
  }
  return out;
}
