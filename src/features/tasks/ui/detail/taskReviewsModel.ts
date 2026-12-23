// 1 件の画面の「レビュー指摘」欄の計算: 見出しの側ごとのレビュー完了回数・指摘件数、レビューごと（両側。新しく始めた順）の見出しと数・
// まだ答えていない「人の判断が要る」の数・☑ の数・部分ごとの観点と指摘、レビューのファイル、直す指摘（一覧）と進み、修正時の作業場所候補
import type { Chat } from "@shared/chat/types";
import type { GitWorktree } from "@shared/foundation/workplace";
import { fixingSideOf, fixScopeOf, inFixScope, isUnanswered, unansweredLabelOf } from "@shared/tasks/findings";
import {
  completedReviewCountOf,
  findingsInReview,
  REVIEW_PART_LABELS,
  REVIEW_PARTS,
  REVIEW_SIDE_LABELS,
  REVIEW_SIDES,
  reviewingSideOf,
  reviewTitle,
  standaloneFindings,
  viewpointsOf,
  type ReviewPart,
  type ReviewSide,
  type ReviewStatus,
  type TaskReview,
  type TaskReviewFinding,
  type TaskReviewViewpoint,
} from "@shared/tasks/reviews";
import type { TaskPromptKind } from "@shared/tasks/prompts";
import type { TaskDetail, TaskSummary } from "@shared/tasks/types";
import { reviewedWorkplaceOf, taskWorktreeLabel, type ReviewedWorkplace, type StartTarget } from "./taskStartModel";

export interface ReviewHeaderSummary {
  /** 「仕様レビュー完了 1 回・実装後レビュー完了 2 回」（まだしていない側は出さない）。どちらもなく、レビューのファイルだけなら「レビュー完了回数の記録なし」 */
  completedLabel: string;
  /** 「未対応 1 / 全 3 件」または「指摘 0 件」 */
  findingLabel: string;
}

/** レビューの中の、部分ごとの観点と指摘（実装後レビューはコード・仕様の見出しを付ける。仕様レビューは部分を持たないので 1 つで見出しなし） */
export interface ViewpointGroupView {
  part: ReviewPart | null;
  head: string | null;
  viewpoints: TaskReviewViewpoint[];
  findings: TaskReviewFinding[];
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
  findings: TaskReviewFinding[];
  defaultOpen: boolean;
}

export interface ReviewsView {
  /** レビューごと（両側。新しく始めた順） */
  rounds: ReviewRoundView[];
  /** レビュー中で、その側の回がまだ始まっていない（AI がレビューを始めると回が出ることを添える。始まっていれば null） */
  waiting: ReviewSide | null;
  /** どのレビューにも紐づかない指摘（回が始まる前やレビューの外で人が足したもの） */
  standalone: TaskReviewFinding[];
  /** タスクのフォルダの直下のレビューのファイル */
  files: string[];
}

/** 「レビュー指摘」欄の見出しに出す、側ごとの完了の回数と指摘の件数（欄を閉じていても読める） */
export function reviewSectionSummaryOf(
  task: Pick<TaskSummary, "open_findings_count" | "total_findings_count">,
  reviews: readonly Pick<TaskReview, "side" | "status">[],
  fileCount: number,
): ReviewHeaderSummary {
  const done = REVIEW_SIDES.flatMap((side) => {
    const n = completedReviewCountOf(reviews, side);
    return n > 0 ? [`${REVIEW_SIDE_LABELS[side]}完了 ${n} 回`] : [];
  });
  const completedLabel = done.length > 0 ? done.join("・") : fileCount > 0 ? "レビュー完了回数の記録なし" : "レビュー完了 0 回";
  const findingLabel = task.total_findings_count > 0 ? `未対応 ${task.open_findings_count} / 全 ${task.total_findings_count} 件` : "指摘 0 件";
  return { completedLabel, findingLabel };
}

/** 回の状態の添え書き（完了は添えない） */
const STATUS_NOTES: Record<ReviewStatus, string> = { in_progress: "（進行中）", interrupted: "（中断中）", closed: "（中断して閉じた）", completed: "" };

/** レビューの見出し（「仕様レビュー 1 回目」「実装後レビュー 2 回目（中断中）」） */
export const reviewRoundTitle = (review: Pick<TaskReview, "side" | "review_number" | "status">): string =>
  `${reviewTitle(review.side, review.review_number)}${STATUS_NOTES[review.status]}`;

/** レビューの数（「観点 2/4・指摘 0 件」。完了した回の指摘は終えたときに固めた件数で、記録がなければ「指摘数の記録なし」） */
export function reviewRoundCountLabel(review: Pick<TaskReview, "status" | "finding_count">, viewpoints: readonly Pick<TaskReviewViewpoint, "checked_at">[], findings: number): string {
  const checked = viewpoints.filter((v) => v.checked_at !== null).length;
  const count = review.status === "completed" ? review.finding_count : findings;
  return `観点 ${checked}/${viewpoints.length}・${count === null ? "指摘数の記録なし" : `指摘 ${count} 件`}`;
}

/**
 * 部分ごとの観点と指摘（実装後レビューは観点がなくてもコード・仕様の両方を出す。人がどちらへも足せるように）。部分のない指摘（実装後レビューで
 * 再指摘した仕様側の指摘）はコードに並べる
 */
export function viewpointGroupsOf(review: Pick<TaskReview, "id" | "side">, viewpoints: readonly TaskReviewViewpoint[], findings: readonly TaskReviewFinding[]): ViewpointGroupView[] {
  const list = viewpointsOf(viewpoints, review.id);
  if (review.side === "spec") return [{ part: null, head: null, viewpoints: list, findings: [...findings] }];
  return REVIEW_PARTS.map((part) => ({
    part,
    head: REVIEW_PART_LABELS[part],
    viewpoints: list.filter((v) => (v.part ?? "code") === part),
    findings: findings.filter((f) => (f.part ?? "code") === part),
  }));
}

/** ☑ の付いた指摘か（☑ は未対応にだけ付くが、画面の古い中身でも数えないよう状態も見る） */
const isChecked = (f: Pick<TaskReviewFinding, "status" | "selected_for_fix">): boolean => f.status === "open" && f.selected_for_fix;

/** 回の見出しに出す「☑ N 件」（0 件なら null）。古い回で付けた ☑ も、直すボタンに入る前に見えるように */
export function checkedLabelOf(findings: readonly Pick<TaskReviewFinding, "status" | "selected_for_fix">[]): string | null {
  const n = findings.filter(isChecked).length;
  return n > 0 ? `☑ ${n} 件` : null;
}

/**
 * レビュー指摘欄の中身（レビューごと（新しく始めた順）・回が始まる前の案内・手動登録の指摘・レビューのファイル）。初めて見るときは、
 * まだ終えていない回を開き、なければいちばん新しい回だけを開く。直す範囲の ☑ がある回も開く（古い回の ☑ が、見えないまま直しに入らないように）
 */
export function reviewsViewOf(detail: Pick<TaskDetail, "task" | "reviews" | "viewpoints" | "findings">, files: readonly string[]): ReviewsView {
  const sorted = [...detail.reviews].sort((a, b) => b.id - a.id);
  const anyOpen = sorted.some((r) => r.status === "in_progress" || r.status === "interrupted");
  const scope = fixScopeOf(detail.task.state);
  const rounds = sorted.map((review, index): ReviewRoundView => {
    const findings = findingsInReview(detail.findings, review.id);
    const open = review.status === "in_progress" || review.status === "interrupted";
    const checkedInScope = findings.some((f) => isChecked(f) && inFixScope(scope, f));
    return {
      review,
      title: reviewRoundTitle(review),
      countLabel: reviewRoundCountLabel(review, viewpointsOf(detail.viewpoints, review.id), findings.length),
      unansweredLabel: unansweredLabelOf(findings),
      checkedLabel: checkedLabelOf(findings),
      groups: viewpointGroupsOf(review, detail.viewpoints, findings),
      findings,
      defaultOpen: (anyOpen ? open : index === 0) || checkedInScope,
    };
  });
  const side = reviewingSideOf(detail.task.state);
  return { rounds, waiting: side !== null && !detail.task.review_started ? side : null, standalone: standaloneFindings(detail.findings), files: [...files] };
}

/** 直すボタンのポップオーバーに並べる、直す指摘の 1 行 */
export interface FixListItem {
  id: number;
  title: string;
  /** 「実装後レビュー 1 回目・コード」「手動登録」（最後に出た回と部分。まだ答えていない人の判断が要るものは「・まだ答えていない」） */
  where: string;
}

/**
 * 直すボタンのポップオーバーに並べる、直す指摘（ids。並びは指摘の並び）。どの回で出たかを添える（古い回で付けた ☑ も、頼む前に見えるように）。
 * 回は最後に報告・再指摘した回（「レビュー指摘」の欄で並ぶ回と同じ）
 */
export function fixListOf(findings: readonly TaskReviewFinding[], ids: readonly number[]): FixListItem[] {
  return findings.flatMap((f) => {
    if (!ids.includes(f.id)) return [];
    const last = f.entries.findLast((e) => (e.kind === "reported" || e.kind === "reopened") && e.review_side !== null && e.review_number !== null);
    const round = last?.review_side && last.review_number !== null ? reviewTitle(last.review_side, last.review_number) : "手動登録";
    const where = [round, f.part === null ? null : REVIEW_PART_LABELS[f.part], isUnanswered(f) ? "まだ答えていない" : null].filter((part) => part !== null);
    return [{ id: f.id, title: f.title, where: where.join("・") }];
  });
}

/** 直すボタンのポップオーバーの先頭の説明（直すのは ☑ の付いた指摘だけ。仕様側は仕様書と設計書だけを直し、実装後レビューの直しはステップを書いてから直す） */
export const fixButtonNoteOf = (kind: TaskPromptKind, count: number): string =>
  kind === "spec_fix"
    ? `☑ の付いた仕様側の ${count} 件の指摘だけを、仕様書（設計書があれば、食い違う所も）を直して修正します（コードは変えません）。`
    : `☑ の付いた ${count} 件の指摘から直しのステップを書いて、修正します。`;

/** 修正の状態の進み（直す指摘のうち修正済み・見送りの数。修正の記録で数えるので、直し終えて ☑ が外れたものも分母に残る。ほかの状態は null） */
export const fixProgressLabelOf = (task: Pick<TaskSummary, "state" | "fix_selected_total" | "fix_selected_done">): string | null =>
  fixingSideOf(task.state) === null ? null : `直す指摘の進み: ${task.fix_selected_done}/${task.fix_selected_total} 件対応済み`;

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
