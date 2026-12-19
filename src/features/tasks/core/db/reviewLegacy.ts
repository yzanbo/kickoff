// 控えから戻すレビューの記録・観点・指摘の型と、古い控え（側を持たない回ごとの記録・history だけの控え）の読み替え
import type { TaskState } from "@shared/chat/chatTask";
import type { FindingAnswer, FindingEntryKind, FindingOption, FindingStatus, ReviewPart, ReviewSide, ReviewStatus, ReviewWorkplaceKind } from "@shared/tasks/reviews";
import type { Actor } from "@shared/tasks/types";
import type { StateChange } from "./records";
import type { RestoredViewpoint } from "./viewpoints";

/** 控えから戻すレビューの記録（観点は並びの順） */
export interface RestoredReview {
  side: ReviewSide;
  review_number: number;
  status: ReviewStatus;
  workplace_kind: ReviewWorkplaceKind | null;
  worktree_path: string | null;
  finding_count: number | null;
  started_at: string;
  completed_at: string | null;
  viewpoints: readonly RestoredViewpoint[];
}

/** 控えから戻す指摘の経緯（レビューは側と番号で指す） */
export interface RestoredFindingEntry {
  review_side: ReviewSide | null;
  review_number: number | null;
  kind: FindingEntryKind;
  note: string | null;
  actor: Actor;
  created_at: string;
}

/** 控えから戻す指摘（☑ は未対応のものだけ戻す。表の CHECK に合わせるため） */
export interface RestoredFinding {
  first_review_side: ReviewSide | null;
  first_review_number: number | null;
  title: string;
  body: string;
  evidence: string | null;
  side: ReviewSide;
  part: ReviewPart | null;
  status: FindingStatus;
  resolution: string | null;
  selected_for_fix: boolean;
  needs_human: boolean;
  question: string | null;
  options: FindingOption[] | null;
  skip_reason: string | null;
  answer: FindingAnswer | null;
  created_by: Actor;
  updated_by: Actor;
  created_at: string;
  updated_at: string;
  entries: readonly RestoredFindingEntry[];
}

/** 古い控えのレビューの記録（側を持たず、実装の回 impl_round を持つ。どれも実装後レビュー） */
export type LegacyReview = Omit<RestoredReview, "side" | "viewpoints"> & { impl_round: number };

/** 古い控えのレビューの観点（回ごとの review の行） */
export interface LegacyViewpoint {
  text: string;
  round: number;
  checked_at: string | null;
  checked_by: Actor | null;
}

/**
 * 旧控え（reviews を持たない控え）の history から完了したレビューの回を復元する（history は読むときにいまの状態へ割り当て済み。legacyStates.ts）。
 * 移行 SQL（TASKS_SCHEMA_V21）と同じく実装後レビュー中 → 実装後レビュー確認を 1 回とし、指摘数・作業場所は null。
 * 旧控えの回は、取消のほかから仕様作成（古い検討中）へ戻るたびに増えていた。取り込み時点の状態が実装後レビュー中なら進行中の回を 1 つ足す（完了回数は増やさない）
 */
export function deriveLegacyReviews(history: readonly StateChange[], currentRound: number, state: TaskState, stateChangedAt: string): LegacyReview[] {
  const out: LegacyReview[] = [];
  let round = 1;
  const base = { workplace_kind: null, worktree_path: null, finding_count: null };
  for (const h of history) {
    if (h.to === "spec_writing" && h.from !== "cancelled") round = Math.min(currentRound, round + 1);
    if (h.from === "impl_reviewing" && h.to === "impl_review_checking") {
      out.push({ ...base, review_number: out.length + 1, impl_round: round, status: "completed", started_at: h.at, completed_at: h.at });
    }
  }
  if (state === "impl_reviewing") out.push({ ...base, review_number: out.length + 1, impl_round: currentRound, status: "in_progress", started_at: stateChangedAt, completed_at: null });
  return out;
}

/**
 * 古い控えの回ごとの記録と観点を、移行（schema.ts の v26）と同じ決まりで、側を持つ記録へ読み替える: 記録はどれも実装後レビューで番号はそのまま、
 * 進行中のまま実装後レビュー中を出た記録は中断中。観点は、その回の最後の記録へ（部分はコード）。観点があって記録のない回は記録を足す
 * （いまの回で実装後レビュー中なら進行中で状態を移した時刻から、ほかは完了で指摘 0 件。番号はいまの最大の続き。完了の時刻は観点のチェック、なければ at）
 */
export function reviewsFromRounds(
  list: readonly LegacyReview[],
  points: readonly LegacyViewpoint[],
  b: { round: number; state: TaskState; at: string; stateChangedAt: string },
): RestoredReview[] {
  const reviewing = b.state === "impl_reviewing";
  const all = list.map(({ impl_round, ...r }): { impl_round: number; review: RestoredReview } => ({
    impl_round,
    review: { ...r, side: "impl", status: r.status === "in_progress" && !reviewing ? "interrupted" : r.status, viewpoints: [] },
  }));
  let next = list.reduce((max, r) => Math.max(max, r.review_number), 0) + 1;
  for (const round of [...new Set(points.map((p) => p.round))].sort((x, y) => x - y)) {
    if (all.some((r) => r.impl_round === round)) continue;
    const checks = points.flatMap((p) => (p.round === round && p.checked_at !== null ? [p.checked_at] : [])).sort();
    const active = reviewing && round === b.round && !all.some((r) => r.review.status === "in_progress");
    const review: RestoredReview = active
      ? { side: "impl", review_number: next, status: "in_progress", workplace_kind: null, worktree_path: null, finding_count: null, started_at: b.stateChangedAt, completed_at: null, viewpoints: [] }
      : { side: "impl", review_number: next, status: "completed", workplace_kind: null, worktree_path: null, finding_count: 0, started_at: checks[0] ?? b.at, completed_at: checks.at(-1) ?? b.at, viewpoints: [] };
    all.push({ impl_round: round, review });
    next++;
  }
  return all.map(({ impl_round, review }) => {
    const last = Math.max(...all.filter((r) => r.impl_round === impl_round).map((r) => r.review.review_number));
    if (review.review_number !== last) return review;
    return { ...review, viewpoints: points.filter((p) => p.round === impl_round).map(({ text, checked_at, checked_by }) => ({ text, part: "code" as const, checked_at, checked_by })) };
  });
}
