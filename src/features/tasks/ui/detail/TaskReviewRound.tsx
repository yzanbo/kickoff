import type { TaskSummary } from "@shared/tasks/types";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { Tag } from "@/foundation/ui/kit/Tag";
import { formatDayTime, formatFullDateTime } from "@/foundation/ui/lib/time";
import { ReviewViewpoints } from "./ReviewViewpoints";
import { DraftHoldArea, useHeldFold } from "./sections/draftHold";
import { DoneFold } from "./sections/DoneFold";
import { FindingList } from "./sections/FindingList";
import { viewpointProgressOf, type ReviewRoundView } from "./sections/reviewSectionModel";
import { useKeptDefault } from "./sections/useKeptDefault";
import { doneFoldKey, reviewRoundFoldKey } from "./taskFoldKeys";

/** 指摘がないときの文（完了した回は固めた件数で。まだ終えていない回はこれから足される） */
const emptyFindingsText = (round: ReviewRoundView): string => {
  const { status, finding_count } = round.review;
  if (status !== "completed") return "まだ指摘は登録されていません。";
  return finding_count === null ? "この回の指摘数の記録はありません。" : "この回では指摘なし";
};

/**
 * レビュー 1 件（「実装後レビュー 2 回目（中断中）」と「観点 2/4・指摘 0 件」と「まだ答えていない 人の判断が要る N 件」と「☑ N 件」の見出しで、独立して開閉を保存する）。
 * 中に部分ごと（実装後レビューはコード・仕様）の指摘と、1 行に畳んだ観点を並べる。指摘はその回で報告・再指摘されたもの
 */
export function TaskReviewRound({ projectId, task, round }: { projectId: number; task: Pick<TaskSummary, "number" | "state_changed_at">; round: ReviewRoundView }) {
  const { review } = round;
  const { number } = task;
  const defaultOpen = useKeptDefault(task.state_changed_at, round.defaultOpen);
  const fold = useHeldFold(useFold("tasks", reviewRoundFoldKey(projectId, number, review.side, review.review_number), { defaultOpen }));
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
            {group.head && <div className="task-review-part-head muted small">{group.head}の指摘</div>}
            {group.findings.length === 0 && <p className="task-detail-note muted small">{emptyFindingsText(round)}</p>}
            <FindingList projectId={projectId} number={number} side={review.side} scope={scope} listKey={`${scope}:${group.part ?? "all"}`} findings={group.findings} />
            <DoneFold label="観点" note={viewpointProgressOf(group.viewpoints)} foldKey={doneFoldKey(projectId, number, "viewpoints", `${scope}:${group.part ?? "all"}`)}>
              <ReviewViewpoints projectId={projectId} number={number} review={review} group={group} />
            </DoneFold>
          </div>
        ))}
      </DraftHoldArea>
    </FoldSection>
  );
}
