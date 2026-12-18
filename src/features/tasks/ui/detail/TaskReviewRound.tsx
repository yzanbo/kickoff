import { useFold } from "@/foundation/ui/hooks/useFold";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { formatDayTime, formatFullDateTime } from "@/foundation/ui/lib/time";
import { ReviewViewpoints } from "./ReviewViewpoints";
import { TaskFindingRow } from "./TaskFindingRow";
import { reviewRoundFoldKey } from "./taskFoldKeys";
import type { ReviewRoundView } from "./taskReviewsModel";

/** 指摘がないときの文（完了した回は固めた件数で。まだ終えていない回はこれから足される） */
const emptyFindingsText = (round: ReviewRoundView): string => {
  const { status, finding_count } = round.review;
  if (status !== "completed") return "まだ指摘は登録されていません。";
  return finding_count === null ? "この回の指摘数の記録はありません。" : "この回では指摘なし";
};

/**
 * レビュー 1 件（「実装後レビュー 2 回目（中断中）」と「観点 2/4・指摘 0 件」の見出しで、独立して開閉を保存する）。中に部分ごとの観点
 * （実装後レビューはコード・仕様）と、その回で報告・再指摘された指摘を並べる。実装後レビュー確認では未対応の指摘を修正対象に選べる
 */
export function TaskReviewRound({
  projectId,
  number,
  round,
  selectable,
  selectedIds,
  onToggleSelect,
}: {
  projectId: number;
  number: number;
  round: ReviewRoundView;
  selectable: boolean;
  selectedIds: ReadonlySet<number>;
  onToggleSelect: (id: number, checked: boolean) => void;
}) {
  const { review, findings } = round;
  const fold = useFold("tasks", reviewRoundFoldKey(projectId, number, review.side, review.review_number), { defaultOpen: round.defaultOpen });
  const scope = `rev-${review.side}-${review.review_number}`;
  return (
    <FoldSection
      look={FOLD_ROW}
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
        </span>
      }
      open={fold.open}
      onToggle={fold.toggle}
    >
      {round.groups.map((group) => (
        <ReviewViewpoints key={group.part ?? "all"} projectId={projectId} number={number} review={review} group={group} />
      ))}
      <div className="task-review-part-head muted small">指摘</div>
      {findings.length === 0 ? (
        <p className="task-detail-note muted small">{emptyFindingsText(round)}</p>
      ) : (
        <ul className="task-findings">
          {findings.map((f) => (
            <TaskFindingRow
              key={f.id}
              projectId={projectId}
              number={number}
              scope={scope}
              finding={f}
              selectable={selectable && f.status === "open"}
              selected={selectedIds.has(f.id)}
              onToggleSelect={onToggleSelect}
            />
          ))}
        </ul>
      )}
    </FoldSection>
  );
}
