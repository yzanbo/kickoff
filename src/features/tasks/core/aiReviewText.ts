// AI に渡すレビュー履歴・レビュー指摘の行（aiText.ts から分けた純粋な関数）
import { FINDING_STATUS_LABELS, type TaskReview, type TaskReviewFinding } from "@shared/tasks/reviews";
import type { TaskSummary } from "@shared/tasks/types";

const oneLine = (text: string): string => text.replace(/\s*\n\s*/g, " ").trim();

const findingLine = (f: TaskReviewFinding): string => {
  const marks = [
    FINDING_STATUS_LABELS[f.status],
    f.selected_for_fix && "今回修正対象",
    f.first_review_number !== null && `${f.first_review_number} 回目報告`,
  ].filter(Boolean);
  const parts = [
    `ID ${f.id}: ${oneLine(f.title)}［${marks.join("・")}］`,
    f.evidence && `根拠: ${oneLine(f.evidence)}`,
    f.body && `内容: ${oneLine(f.body)}`,
    f.resolution && `${f.status === "wont_fix" ? "見送り理由" : "修正内容"}: ${oneLine(f.resolution)}`,
  ].filter(Boolean);
  return `  - ${parts.join(" / ")}`;
};

/** タスクの文脈・read_task に添えるレビュー回数・履歴・指摘の行 */
export function reviewLines(summary: TaskSummary, reviews: readonly TaskReview[], findings: readonly TaskReviewFinding[]): string[] {
  const lines: string[] = [];
  const active = reviews.find((r) => r.status === "in_progress");
  const fixed = summary.state === "impl_review_fixed";
  if (summary.review_completed_count > 0 || active || fixed) {
    const parts = [
      `完了 ${summary.review_completed_count} 回`,
      active && `現在 ${active.review_number} 回目のレビュー中`,
      fixed && "指摘修正後の再レビューがまだ",
    ].filter(Boolean);
    lines.push(`- レビュー履歴: ${parts.join("・")}`);
  }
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
  } else if (summary.state === "impl_reviewing") {
    lines.push("- レビュー指摘: まだありません（見つけた問題は edit_task の add_finding で登録する）");
  }
  return lines;
}
