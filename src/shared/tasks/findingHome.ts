// 指摘をどの欄（側と回）で数えるか。同じ指摘が前のレビューの残り・再指摘として何度も挙がるので、数えるのは 1 か所だけにする
// （ほかの回には行だけを残し、数・☑・直す指摘の一覧は、どれもここから引く）
import { taskPhaseOf, type TaskState } from "@shared/chat/chatTask";
import { countsInFix, isUnanswered, sideOfPhase } from "./findings";
import type { ReviewSide, TaskReviewFinding, TaskReviewFindingEntry } from "./reviews";

/** 数える欄（reviewId = その側のレビューの記録の ID。null = どの回でもない「手動登録の指摘」） */
export interface FindingHome {
  side: ReviewSide;
  reviewId: number | null;
}

type EntryFacts = Pick<TaskReviewFindingEntry, "review_id" | "review_side" | "kind">;
type HomeFacts = Pick<TaskReviewFinding, "side"> & { entries: readonly EntryFacts[] };

/** 最後に挙がった回（報告・再指摘のうち、回が分かるもの。side を渡したらその側だけ。経緯は古い順） */
function lastRoundOf(entries: readonly EntryFacts[], side?: ReviewSide): { side: ReviewSide; reviewId: number } | null {
  for (const e of entries.toReversed()) {
    if ((e.kind !== "reported" && e.kind !== "reopened") || e.review_id === null || e.review_side === null) continue;
    if (side === undefined || e.review_side === side) return { side: e.review_side, reviewId: e.review_id };
  }
  return null;
}

/**
 * 指摘を数える欄。最後に挙がった回で数え、どの回でも挙がっていなければ、その側の「手動登録の指摘」。
 * 仕様側の指摘が実装後レビューで再び挙がり、そのあとタスクが仕様か設計へ戻ったら、仕様レビューで数える
 * （そこで直すのは仕様側の指摘だけなので、直す指摘がいまの作業の欄にないことにならないように）。逆に、実装側の指摘は、仕様レビューの間に
 * 未対応へ戻して仕様レビューの回が付いても、実装後レビューで数える（仕様の修正では直さないため）
 */
export function findingHomeOf(f: HomeFacts, state: TaskState): FindingHome {
  const last = lastRoundOf(f.entries);
  if (last === null) return { side: f.side, reviewId: null };
  if (last.side === "spec" && f.side === "impl") return lastRoundOf(f.entries, "impl") ?? { side: "impl", reviewId: null };
  if (last.side === "impl" && f.side === "spec" && sideOfPhase(taskPhaseOf(state)) === "spec") return lastRoundOf(f.entries, "spec") ?? { side: "spec", reviewId: null };
  return last;
}

/** 欄ごとの指摘の数（fixTotal・fixDone = いまの修正の対象と、そのうち直し終えたもの・unanswered = まだ答えていない「人の判断が要る」指摘） */
export interface SideCounts {
  open: number;
  total: number;
  fixTotal: number;
  fixDone: number;
  unanswered: number;
}

type CountFacts = HomeFacts & Pick<TaskReviewFinding, "id" | "status" | "selected_for_fix" | "needs_human" | "answer">;

/** 欄ごとの数（どの指摘も片方の側だけで数えるので、両側の合計はタスク全体の件数（findings.ts の findingCountsOf）と同じになる） */
export function sideCountsOf(state: TaskState, findings: readonly CountFacts[], fixTargetIds: readonly number[]): Record<ReviewSide, SideCounts> {
  const empty = (): SideCounts => ({ open: 0, total: 0, fixTotal: 0, fixDone: 0, unanswered: 0 });
  const counts: Record<ReviewSide, SideCounts> = { spec: empty(), impl: empty() };
  const targets = new Set(fixTargetIds);
  for (const f of findings) {
    const c = counts[findingHomeOf(f, state).side];
    const open = f.status === "open";
    c.total++;
    if (open) c.open++;
    if (isUnanswered(f)) c.unanswered++;
    if (countsInFix(f, targets)) {
      c.fixTotal++;
      if (!open) c.fixDone++;
    }
  }
  return counts;
}
