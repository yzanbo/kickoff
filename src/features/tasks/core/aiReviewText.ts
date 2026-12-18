// AI に渡すレビューの記録・観点・レビュー指摘の行（aiText.ts から分けた純粋な関数）
import {
  completedReviewCountOf,
  FINDING_STATUS_LABELS,
  REVIEW_PART_LABELS,
  REVIEW_SIDE_LABELS,
  REVIEW_SIDES,
  REVIEW_STATUS_LABELS,
  reviewingSideOf,
  reviewTitle,
  viewpointsOf,
  type TaskReview,
  type TaskReviewFinding,
  type TaskReviewViewpoint,
} from "@shared/tasks/reviews";
import type { TaskSummary } from "@shared/tasks/types";

const oneLine = (text: string): string => text.replace(/\s*\n\s*/g, " ").trim();

const findingLine = (f: TaskReviewFinding): string => {
  const marks = [
    FINDING_STATUS_LABELS[f.status],
    f.selected_for_fix && "今回修正対象",
    f.first_review_side !== null && f.first_review_number !== null && `${reviewTitle(f.first_review_side, f.first_review_number)}で報告`,
  ].filter(Boolean);
  const parts = [
    `ID ${f.id}: ${oneLine(f.title)}［${marks.join("・")}］`,
    f.evidence && `根拠: ${oneLine(f.evidence)}`,
    f.body && `内容: ${oneLine(f.body)}`,
    f.resolution && `${f.status === "wont_fix" ? "見送り理由" : "修正内容"}: ${oneLine(f.resolution)}`,
  ].filter(Boolean);
  return `  - ${parts.join(" / ")}`;
};

/** 観点の行（「  - [x] 観点 ID 5（コード）: 文（AI がチェック）」。ID は edit_task・check_step の viewpoint_id） */
function viewpointLine(v: TaskReviewViewpoint): string {
  const by = v.checked_by === null ? "" : v.checked_by === "ai" ? "（AI がチェック）" : "（人がチェック）";
  const part = v.part === null ? "" : `（${REVIEW_PART_LABELS[v.part]}）`;
  return `  - [${v.checked_at === null ? " " : "x"}] 観点 ID ${v.id}${part}: ${oneLine(v.text)}${by}`;
}

/** レビューの記録の 1 行（側ごとの完了の回数と、終えていない回） */
function historyLine(reviews: readonly TaskReview[]): string | null {
  const parts = REVIEW_SIDES.flatMap((side) => {
    const done = completedReviewCountOf(reviews, side);
    const open = reviews.find((r) => r.side === side && (r.status === "in_progress" || r.status === "interrupted"));
    return [done > 0 && `${REVIEW_SIDE_LABELS[side]}完了 ${done} 回`, open && `${reviewTitle(side, open.review_number)}は${REVIEW_STATUS_LABELS[open.status]}`].filter(Boolean);
  });
  return parts.length > 0 ? `- レビューの記録: ${parts.join("・")}` : null;
}

/** レビュー中のいまの回と観点の行（回が始まる前は、観点を書くと始まること） */
function reviewingLines(summary: TaskSummary, reviews: readonly TaskReview[], viewpoints: readonly TaskReviewViewpoint[]): string[] {
  const side = reviewingSideOf(summary.state);
  if (side === null) return [];
  const started = reviews.find((r) => r.side === side && r.status === "in_progress");
  if (!started) return [`- いまのレビューの回: まだ始まっていません（edit_task の write_viewpoints で観点を書くと、${REVIEW_SIDE_LABELS[side]}の回が始まります）`];
  const list = viewpointsOf(viewpoints, started.id);
  const title = reviewTitle(side, started.review_number);
  if (list.length === 0) return [`- いまのレビュー「${title}」の観点: まだありません（edit_task の write_viewpoints で見る観点を書く）`];
  return [`- いまのレビュー「${title}」の観点（[x] は見たもの）:`, ...list.map(viewpointLine)];
}

/** タスクの文脈・read_task に添えるレビューの記録・いまの回の観点・指摘の行 */
export function reviewLines(summary: TaskSummary, reviews: readonly TaskReview[], findings: readonly TaskReviewFinding[], viewpoints: readonly TaskReviewViewpoint[]): string[] {
  const history = historyLine(reviews);
  const fixed = summary.state === "impl_review_fixed" ? ["- 指摘修正後の再レビューがまだです"] : [];
  const lines = [...(history === null ? [] : [history]), ...fixed, ...reviewingLines(summary, reviews, viewpoints)];
  if (summary.state === "impl_review_fixing") {
    const selected = findings.filter((f) => f.selected_for_fix);
    lines.push(`- 今回修正対象のレビュー指摘（${summary.fix_selected_done}/${summary.fix_selected_total} 対応済み。選んだ指摘だけを直す）:`);
    if (selected.length > 0) lines.push(...selected.map(findingLine));
    const others = findings.filter((f) => !f.selected_for_fix);
    if (others.length > 0) lines.push(`- そのほかのレビュー指摘（今回の修正対象外）:`, ...others.map(findingLine));
    return lines;
  }
  if (findings.length > 0) {
    lines.push(`- レビュー指摘（未対応 ${summary.open_findings_count} / 全 ${summary.total_findings_count} 件）:`, ...findings.map(findingLine));
  } else if (reviewingSideOf(summary.state) !== null) {
    lines.push("- レビュー指摘: まだありません（見つけた問題は edit_task の add_finding で登録する）");
  }
  return lines;
}
