import { useFold } from "@/foundation/ui/hooks/useFold";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { Tag } from "@/foundation/ui/kit/Tag";
import { formatDayTime, formatFullDateTime } from "@/foundation/ui/lib/time";
import { ReviewViewpoints } from "./ReviewViewpoints";
import { DraftHoldArea, useHeldFold } from "./sections/draftHold";
import type { ReviewRoundView } from "./sections/reviewSectionModel";
import { TaskFindingRow } from "./TaskFindingRow";
import { reviewRoundFoldKey } from "./taskFoldKeys";

/** 指摘がないときの文（完了した回は固めた件数で。まだ終えていない回はこれから足される） */
const emptyFindingsText = (round: ReviewRoundView): string => {
  const { status, finding_count } = round.review;
  if (status !== "completed") return "まだ指摘は登録されていません。";
  return finding_count === null ? "この回の指摘数の記録はありません。" : "この回では指摘なし";
};

/**
 * レビュー 1 件（「実装後レビュー 2 回目（中断中）」と「観点 2/4・指摘 0 件」と「まだ答えていない 人の判断が要る N 件」と「☑ N 件」の見出しで、独立して開閉を保存する）。
 * 中に部分ごとの観点と指摘（実装後レビューはコード・仕様）を並べる。指摘はその回で報告・再指摘されたもの
 */
export function TaskReviewRound({ projectId, number, round }: { projectId: number; number: number; round: ReviewRoundView }) {
  const { review } = round;
  const fold = useHeldFold(useFold("tasks", reviewRoundFoldKey(projectId, number, review.side, review.review_number), { defaultOpen: round.defaultOpen }));
  const scope = `rev-${review.side}-${review.review_number}`;
  return (
    <FoldSection
      look={FOLD_ROW}
      className="task-review-round-fold"
      wrapClassName="task-review-round"
      label={
        <span className="task-review-round-head">
          <span>{round.title}</span>
          {review.completed_at && (
            <span className="muted small" data-tip={formatFullDateTime(review.completed_at)}>
              {formatDayTime(review.completed_at)}
            </span>
          )}
          <span className="muted small">{round.countLabel}</span>
          {round.unansweredLabel && <span className="task-review-unanswered small">{round.unansweredLabel}</span>}
          {round.checkedLabel && <Tag className="task-review-checked">{round.checkedLabel}</Tag>}
        </span>
      }
      open={fold.open}
      onToggle={fold.toggle}
    >
      <DraftHoldArea hold={fold.hold}>
        {round.groups.map((group) => (
          <div key={group.part ?? "all"} className="task-review-group">
            <ReviewViewpoints projectId={projectId} number={number} review={review} group={group} />
            {group.findings.length > 0 && (
              <>
                <div className="task-review-part-head muted small">{group.head ? `${group.head}の指摘` : "指摘"}</div>
                <ul className="task-findings">
                  {group.findings.map((f) => (
                    <TaskFindingRow key={f.finding.id} projectId={projectId} number={number} scope={scope} side={review.side} finding={f.finding} movedTo={f.movedTo} />
                  ))}
                </ul>
              </>
            )}
          </div>
        ))}
        {round.groups.every((group) => group.findings.length === 0) && (
          <>
            <div className="task-review-part-head muted small">指摘</div>
            <p className="task-detail-note muted small">{emptyFindingsText(round)}</p>
          </>
        )}
      </DraftHoldArea>
    </FoldSection>
  );
}
