// レビューの欄（仕様レビュー・実装後レビュー）の 1 つの側の計算: 回ごと（新しく始めた順）の見出しと数・まだ答えていない「人の判断が要る」の数・☑ の数・
// 部分ごとの観点と指摘・手動登録の指摘・見出しの数。どの指摘をどこで数えるかは findingHomeOf だけで決める（見出しの数と並びを食い違わせないため）
import type { TaskState } from "@shared/chat/chatTask";
import { findingHomeOf, type SideCounts } from "@shared/tasks/findingHome";
import { fixScopeOf, inFixScope, unansweredLabelOf } from "@shared/tasks/findings";
import {
  completedReviewCountOf,
  findingsInReview,
  isOpenReview,
  REVIEW_PART_LABELS,
  REVIEW_PARTS,
  REVIEW_SIDE_LABELS,
  reviewingSideOf,
  reviewTitle,
  viewpointsOf,
  type ReviewPart,
  type ReviewSide,
  type ReviewStatus,
  type TaskReview,
  type TaskReviewFinding,
  type TaskReviewViewpoint,
} from "@shared/tasks/reviews";
import type { TaskDetail } from "@shared/tasks/types";
import { isFixingFindings, type SectionFacts, type SectionNote } from "./workSectionModel";

/** 回の中の指摘 1 件（movedTo = もう一度挙がって、いまはほかの所で数えている（「2 回目へ」「実装後レビューへ」）。ここで数えるなら null） */
export interface RoundFinding {
  finding: TaskReviewFinding;
  movedTo: string | null;
}

/** レビューの中の、部分ごとの観点と指摘（実装後レビューはコード・仕様の見出しを付ける。仕様レビューは部分を持たないので 1 つで見出しなし） */
export interface ViewpointGroupView {
  part: ReviewPart | null;
  head: string | null;
  viewpoints: TaskReviewViewpoint[];
  findings: RoundFinding[];
}

export interface ReviewRoundView {
  review: TaskReview;
  /** 「実装後レビュー 2 回目（中断中）」 */
  title: string;
  /** 「観点 2/4・指摘 0 件」 */
  countLabel: string;
  /** 「まだ答えていない 人の判断が要る N 件」（0 件なら null） */
  unansweredLabel: string | null;
  /** 「☑ N 件」（0 件なら null。checkedLabelOf） */
  checkedLabel: string | null;
  groups: ViewpointGroupView[];
  defaultOpen: boolean;
}

export interface ReviewSectionView {
  /** 回ごと（新しく始めた順） */
  rounds: ReviewRoundView[];
  /** レビュー中で、この側の回がまだ始まっていない（AI がレビューを始めると回が出ることを添える） */
  waiting: boolean;
  /** 手動登録の指摘（この側で数え、どの回でも挙がっていないもの） */
  standalone: TaskReviewFinding[];
  facts: SectionFacts;
  note: SectionNote;
}

/** 回の状態の添え書き（完了は添えない） */
const STATUS_NOTES: Record<ReviewStatus, string> = { in_progress: "（進行中）", interrupted: "（中断中）", closed: "（中断して閉じた）", completed: "" };

/** レビューの見出し（「仕様レビュー 1 回目」「実装後レビュー 2 回目（中断中）」） */
export const reviewRoundTitle = (review: Pick<TaskReview, "side" | "review_number" | "status">): string =>
  `${reviewTitle(review.side, review.review_number)}${STATUS_NOTES[review.status]}`;

/** 観点の進み（「2/4」） */
export const viewpointProgressOf = (viewpoints: readonly Pick<TaskReviewViewpoint, "checked_at">[]): string =>
  `${viewpoints.filter((v) => v.checked_at !== null).length}/${viewpoints.length}`;

/** レビューの数（「観点 2/4・指摘 0 件」。完了した回の指摘は終えたときに固めた件数で、記録がなければ「指摘数の記録なし」） */
export function reviewRoundCountLabel(review: Pick<TaskReview, "status" | "finding_count">, viewpoints: readonly Pick<TaskReviewViewpoint, "checked_at">[], findings: number): string {
  const count = review.status === "completed" ? review.finding_count : findings;
  return `観点 ${viewpointProgressOf(viewpoints)}・${count === null ? "指摘数の記録なし" : `指摘 ${count} 件`}`;
}

/** 実装後レビューの回の中で並べる部分（部分のない指摘は、仕様レビューで挙がったものがもう一度挙がったので「仕様」） */
const partOf = (f: Pick<TaskReviewFinding, "part">): ReviewPart => f.part ?? "spec";

/** 部分ごとの観点と指摘（実装後レビューは観点がなくてもコード・仕様の両方を出す。人がどちらへも足せるように） */
function viewpointGroupsOf(review: Pick<TaskReview, "side">, viewpoints: readonly TaskReviewViewpoint[], findings: readonly RoundFinding[]): ViewpointGroupView[] {
  if (review.side === "spec") return [{ part: null, head: null, viewpoints: [...viewpoints], findings: [...findings] }];
  return REVIEW_PARTS.map((part) => ({
    part,
    head: REVIEW_PART_LABELS[part],
    viewpoints: viewpoints.filter((v) => (v.part ?? "code") === part),
    findings: findings.filter((f) => partOf(f.finding) === part),
  }));
}

/** ☑ の付いた指摘か（☑ は未対応にだけ付くが、画面の古い中身でも数えないよう状態も見る） */
const isChecked = (f: Pick<TaskReviewFinding, "status" | "selected_for_fix">): boolean => f.status === "open" && f.selected_for_fix;

/** 見出しに出す「☑ N 件」（0 件なら null）。古い回で付けた ☑ も、直すボタンに入る前に見えるように */
export function checkedLabelOf(findings: readonly Pick<TaskReviewFinding, "status" | "selected_for_fix">[]): string | null {
  const n = findings.filter(isChecked).length;
  return n > 0 ? `☑ ${n} 件` : null;
}

/** 回の中の指摘（ここで数えるもの → ほかへ移ったもの） */
function roundFindingsOf(review: TaskReview, detail: Pick<TaskDetail, "reviews" | "findings">, state: TaskState): RoundFinding[] {
  const numberOf = new Map(detail.reviews.map((r) => [r.id, r.review_number]));
  const rows = findingsInReview(detail.findings, review.id).map((finding): RoundFinding => {
    const home = findingHomeOf(finding, state);
    if (home.reviewId === review.id) return { finding, movedTo: null };
    if (home.side !== review.side) return { finding, movedTo: `${REVIEW_SIDE_LABELS[home.side]}へ` };
    const next = home.reviewId === null ? undefined : numberOf.get(home.reviewId);
    return { finding, movedTo: next === undefined ? "手動登録の指摘へ" : `${next} 回目へ` };
  });
  return [...rows.filter((r) => r.movedTo === null), ...rows.filter((r) => r.movedTo !== null)];
}

/** 残りの指摘と、済んだ指摘（修正済み・見送り。1 行に畳む）に分ける（並びは変えない） */
export const splitDoneFindings = (findings: readonly RoundFinding[]): { left: RoundFinding[]; done: RoundFinding[] } => ({
  left: findings.filter((f) => f.finding.status === "open"),
  done: findings.filter((f) => f.finding.status !== "open"),
});

/**
 * 欄の見出しの右の文: 直しているあいだはその欄の直す指摘の進み（直す対象に選ばなかった未対応があれば、その数を前に。狭い幅では後ろから省くので、印の理由を残す）、レビュー中は観点の進み、ほかは未対応の数。
 * 未対応が残っていれば黄色（取消のタスクでは、もう直さないので色を付けない）
 */
function noteOf(side: ReviewSide, state: TaskState, counts: SideCounts, viewpoints: readonly TaskReviewViewpoint[] | null): SectionNote {
  if (isFixingFindings(state) && counts.fixTotal > 0) {
    const fixed = `対応済み ${counts.fixDone}/${counts.fixTotal}`;
    const rest = counts.open - (counts.fixTotal - counts.fixDone);
    return rest > 0 ? { text: `未対応 ${rest}・${fixed}`, tone: "warn" } : { text: fixed, tone: "plain" };
  }
  const left = `未対応 ${counts.open}`;
  const tone = counts.open > 0 && state !== "cancelled" ? "warn" : "plain";
  if (reviewingSideOf(state) !== side || viewpoints === null || viewpoints.length === 0) return { text: left, tone };
  const progress = `観点 ${viewpointProgressOf(viewpoints)}`;
  return { text: counts.open > 0 ? `${progress}・${left}` : progress, tone };
}

/**
 * レビューの欄の 1 つの側の中身。初めて見るときは、まだ終えていない回を開き、なければいちばん新しい回だけを開く。直す範囲の ☑ がある回も開く
 * （古い回の ☑ が、見えないまま直しに入らないように）。hasFiles = レビューのファイルがあるか（まだ読めていなければ null）
 */
export function reviewSectionViewOf(
  detail: Pick<TaskDetail, "task" | "reviews" | "viewpoints" | "findings">,
  side: ReviewSide,
  counts: SideCounts,
  hasFiles: boolean | null,
): ReviewSectionView {
  const { state } = detail.task;
  const sorted = detail.reviews.filter((r) => r.side === side).sort((a, b) => b.id - a.id);
  const running = sorted.find((r) => isOpenReview(r.status));
  const scope = fixScopeOf(state);
  const rounds = sorted.map((review, index): ReviewRoundView => {
    const viewpoints = viewpointsOf(detail.viewpoints, review.id);
    const findings = roundFindingsOf(review, detail, state);
    const counted = findings.flatMap((f) => (f.movedTo === null ? [f.finding] : []));
    return {
      review,
      title: reviewRoundTitle(review),
      countLabel: reviewRoundCountLabel(review, viewpoints, findings.length),
      unansweredLabel: unansweredLabelOf(counted),
      checkedLabel: checkedLabelOf(counted),
      groups: viewpointGroupsOf(review, viewpoints, findings),
      defaultOpen: (running ? isOpenReview(review.status) : index === 0) || counted.some((f) => isChecked(f) && inFixScope(scope, f)),
    };
  });
  const standalone = detail.findings.filter((f) => {
    const home = findingHomeOf(f, state);
    return home.side === side && home.reviewId === null;
  });
  const listed = rounds.length > 0 || standalone.length > 0;
  return {
    rounds,
    waiting: reviewingSideOf(state) === side && !detail.task.review_started,
    standalone,
    facts: {
      filled: listed ? true : hasFiles,
      // 回も指摘もなくファイルだけがあれば、記録の外でレビューしたものとみなす
      finished: completedReviewCountOf(detail.reviews, side) > 0 || (listed ? false : hasFiles),
      left: counts.open,
      fixing: counts.fixTotal > counts.fixDone,
    },
    note: noteOf(side, state, counts, running ? viewpointsOf(detail.viewpoints, running.id) : null),
  };
}
