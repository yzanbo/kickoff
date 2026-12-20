// AI に渡すレビューの記録・観点・レビュー指摘の行（aiText.ts から分けた純粋な関数）。指示に添える文脈では、済んだ指摘（修正済み・見送り）を
// 1 行（ID・題・状態）にする（文脈は変わるたびに丸ごと添え直すので、指摘の数に比例して増え続けないように。全文は read_task で出す）
import {
  answerHeadOf,
  answerTextOf,
  findingChipLabel,
  fixingSideOf,
  fixScopeOf,
  inFixScope,
  isUnanswered,
  resolutionHeadOf,
  skipOptionText,
  unansweredLabelOf,
} from "@shared/tasks/findings";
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

/** 問いと選択肢（番号は answer_finding の answer_option。「直さない」は Kickoff がいつも最後に足す） */
const questionPart = (f: TaskReviewFinding): string | null => {
  if (!f.needs_human || f.question === null) return null;
  const options = [...(f.options ?? []).map((o) => `${oneLine(o.text)}${o.recommended ? "（おすすめ）" : ""}`), skipOptionText(f.skip_reason)];
  return `問い: ${oneLine(f.question)}（選択肢: ${options.map((o, i) => `${i + 1}. ${o}`).join(" ")}）`;
};

const findingLine = (f: TaskReviewFinding): string => {
  const marks = [
    FINDING_STATUS_LABELS[f.status],
    f.selected_for_fix && "☑",
    f.status === "open" && findingChipLabel(f.needs_human),
    isUnanswered(f) && "まだ答えていない",
    `${REVIEW_SIDE_LABELS[f.side]}${f.part === null ? "" : `（${REVIEW_PART_LABELS[f.part]}）`}`,
    f.first_review_side !== null && f.first_review_number !== null && `${reviewTitle(f.first_review_side, f.first_review_number)}で報告`,
  ].filter(Boolean);
  const parts = [
    `ID ${f.id}: ${oneLine(f.title)}［${marks.join("・")}］`,
    f.evidence && `根拠: ${oneLine(f.evidence)}`,
    f.body && `内容: ${oneLine(f.body)}`,
    questionPart(f),
    f.answer && `${answerHeadOf(f.answer)}: ${oneLine(answerTextOf(f, f.answer))}`,
    f.resolution && `${resolutionHeadOf(f)}: ${oneLine(f.resolution)}`,
  ].filter(Boolean);
  return `  - ${parts.join(" / ")}`;
};

/** 指摘の書き方（full = 全文。read_task・brief = 済んだ指摘を 1 行にする。指示に添える文脈） */
export type FindingDetail = "full" | "brief";

/** 済んだ指摘の 1 行（ID・題・状態。根拠・内容・答え・修正内容は read_task で読む） */
const resolvedLine = (f: TaskReviewFinding): string => `  - ID ${f.id}: ${oneLine(f.title)}［${FINDING_STATUS_LABELS[f.status]}］`;

/** 1 件の行（brief では済んだ指摘だけを 1 行にし、未対応は全文のまま） */
const lineOf =
  (detail: FindingDetail) =>
  (f: TaskReviewFinding): string =>
    detail === "brief" && f.status !== "open" ? resolvedLine(f) : findingLine(f);

/** 済んだ指摘を 1 行にしたときに添える行 */
const BRIEF_NOTE = "- 修正済み・見送りの指摘は題だけです（根拠・内容・答え・修正内容は read_task で読む）";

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

/** タスクの文脈・read_task に添えるレビューの記録・いまの回の観点・指摘の行（detail = 指摘の書き方。文脈は brief） */
export function reviewLines(
  summary: TaskSummary,
  reviews: readonly TaskReview[],
  findings: readonly TaskReviewFinding[],
  viewpoints: readonly TaskReviewViewpoint[],
  detail: FindingDetail = "full",
): string[] {
  const line = lineOf(detail);
  const note = detail === "brief" && findings.some((f) => f.status !== "open") ? [BRIEF_NOTE] : [];
  const history = historyLine(reviews);
  const fixed = summary.state === "impl_review_fixed" ? ["- 指摘修正後の再レビューがまだです"] : [];
  const lines = [...(history === null ? [] : [history]), ...fixed, ...reviewingLines(summary, reviews, viewpoints)];
  if (fixingSideOf(summary.state) !== null) {
    // 直すのは直す範囲の ☑ だけ（仕様レビュー修正中なら、実装側の ☑ は残して直さない）
    const scope = fixScopeOf(summary.state);
    const toFix = findings.filter((f) => f.selected_for_fix && inFixScope(scope, f));
    lines.push(`- 今回直すレビュー指摘（☑。${summary.fix_selected_done}/${summary.fix_selected_total} 対応済み。☑ の指摘だけを、答えがあればその答えに従って直す）:`);
    if (toFix.length > 0) lines.push(...toFix.map(line));
    const unanswered = toFix.filter(isUnanswered).length;
    if (unanswered > 0) lines.push(`- ☑ の付いた「人の判断が要る」指摘のうち ${unanswered} 件は、まだ答えがありません（直し始める前にチャットで聞き、edit_task の answer_finding で答えを書く）`);
    const others = findings.filter((f) => !toFix.includes(f));
    if (others.length > 0) lines.push(`- そのほかのレビュー指摘（今回は直さない）:`, ...others.map(line));
    return [...lines, ...note];
  }
  if (findings.length > 0) {
    const unanswered = unansweredLabelOf(findings);
    lines.push(`- レビュー指摘（未対応 ${summary.open_findings_count} / 全 ${summary.total_findings_count} 件${unanswered === null ? "" : `・${unanswered}`}）:`, ...findings.map(line), ...note);
  } else if (reviewingSideOf(summary.state) !== null) {
    lines.push("- レビュー指摘: まだありません（見つけた問題は edit_task の add_finding で登録する）");
  }
  return lines;
}
