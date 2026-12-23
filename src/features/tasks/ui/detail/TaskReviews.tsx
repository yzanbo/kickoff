import "./TaskReviews.css";
import { useState } from "react";
import { FileText, MessageSquareWarning, Plus } from "lucide-react";
import { checkAllViewOf, checkedFixIdsOf, unansweredLabelOf } from "@shared/tasks/findings";
import { taskFolderPath } from "@shared/tasks/names";
import { REVIEW_SIDE_LABELS, reviewingSideOf } from "@shared/tasks/reviews";
import { fixButtonOf } from "@shared/tasks/startButtons";
import type { TaskDetail } from "@shared/tasks/types";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { FOLD_ROW, FoldHead, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { Tag } from "@/foundation/ui/kit/Tag";
import { useOpen } from "@/foundation/ui/navigation/openScope";
import { useNoteList } from "@/features/notes/ui";
import { taskReviewFiles } from "@/features/tasks/ui/fileTreeModel";
import { StepProgressBar } from "@/features/tasks/ui/parts/StepProgressBar";
import { AddFindingForm } from "./AddFindingForm";
import { checkAllFindings } from "./findingActions";
import { TaskFindingRow } from "./TaskFindingRow";
import { taskSectionFoldKey, reviewSpecialFoldKey } from "./taskFoldKeys";
import { TaskReviewFixButton } from "./TaskReviewFixButton";
import { TaskReviewRound } from "./TaskReviewRound";
import { checkedLabelOf, fixProgressLabelOf, reviewSectionSummaryOf, reviewsViewOf } from "./taskReviewsModel";

/**
 * 「レビュー指摘」の欄: 側ごとに完了したレビューの回数・未対応/全件数を見出しに表示（閉じていても読める）。レビューごと（両側）に観点と指摘を並べ、
 * 各回と各指摘の開閉を独立して保存する。直す範囲に未対応があれば［〇〇の未対応をすべてチェック］を置き、確認の状態では ☑ の指摘を
 * 直すボタン（［仕様修正開始］・［実装後レビュー指摘を直す］）で直し始められる。修正の状態では直す指摘の進みを出す。レビュー中で回が始まる前は、AI がレビューを始めると回が出ることを添える
 */
export function TaskReviews({ projectId, detail }: { projectId: number; detail: TaskDetail }) {
  const open = useOpen();
  const { task } = detail;
  const fold = useFold("tasks", taskSectionFoldKey(projectId, task.number, "reviews"), { defaultOpen: true });
  const manualFold = useFold("tasks", reviewSpecialFoldKey(projectId, task.number, "manual"), { defaultOpen: true });
  const legacyFold = useFold("tasks", reviewSpecialFoldKey(projectId, task.number, "legacy-files"), { defaultOpen: false });
  const noteList = useNoteList(projectId, !task.folder_missing);
  const files = !task.folder_missing && noteList.data ? taskReviewFiles(noteList.data.entries, task.folder) : [];
  const summary = reviewSectionSummaryOf(task, detail.reviews, files.length);
  const view = reviewsViewOf(detail, files);
  const [adding, setAdding] = useState(false);
  const checkAll = checkAllViewOf(task.state, detail.findings);
  const fixButton = fixButtonOf(task.state);
  const fixIds = fixButton ? checkedFixIdsOf(task.state, detail.findings) : [];
  const progress = fixProgressLabelOf(task);
  const standaloneUnanswered = unansweredLabelOf(view.standalone);
  const standaloneChecked = checkedLabelOf(view.standalone);

  return (
    <div className={FOLD_ROW.wrap}>
      <FoldHead
        look={FOLD_ROW}
        icon={MessageSquareWarning}
        label={
          <span className="task-review-head-label">
            <span>レビュー指摘</span>
            <span className="task-review-head-meta muted small">{summary.findingLabel}</span>
            <span className="task-review-head-meta task-review-head-done muted small" data-tip={summary.completedLabel}>
              {summary.completedLabel}
            </span>
          </span>
        }
        open={fold.open}
        onToggle={fold.toggle}
        actions={
          <IconButton
            icon={Plus}
            size="sm"
            iconSize={13}
            label="レビュー指摘を登録する"
            onClick={() => {
              if (!fold.open) {
                fold.set(true);
                setAdding(true);
              } else {
                setAdding((v) => !v);
              }
            }}
          />
        }
      />
      {/* 進み（修正中は直す指摘（実装後レビュー修正中の要約の進みは「修正 N」のステップなので、修正の記録の対象の数で描く）、レビュー中はその側のいまの回の観点） */}
      {(task.state === "impl_review_fixing" || task.state === "spec_review_fixing") && (
        <StepProgressBar task={{ state: task.state, steps_checked: task.fix_selected_done, steps_total: task.fix_selected_total }} label="直す指摘の進み" className="task-steps-bar" />
      )}
      {reviewingSideOf(task.state) !== null && <StepProgressBar task={task} className="task-steps-bar" />}
      <Collapse open={fold.open} indent>
        {adding && <AddFindingForm projectId={projectId} number={task.number} state={task.state} onDone={() => setAdding(false)} />}
        {(checkAll || fixButton) && (
          <div className="task-review-fix-bar">
            {checkAll ? (
              <button type="button" className="btn" data-size="xs" onClick={() => void checkAllFindings(projectId, task.number, !checkAll.allChecked)}>
                {checkAll.label}
              </button>
            ) : (
              <span className="muted small">未対応の指摘はありません</span>
            )}
            {fixButton && <TaskReviewFixButton projectId={projectId} detail={detail} button={fixButton} selectedIds={fixIds} />}
          </div>
        )}
        {progress && <p className="task-detail-note muted small">{progress}</p>}
        {view.waiting && (
          <p className="task-detail-note muted small">
            {REVIEW_SIDE_LABELS[view.waiting]}の回は、まだ始まっていません（AI がレビューを始めると、ここに回が出ます）。
          </p>
        )}
        {view.rounds.map((round) => (
          <TaskReviewRound key={round.review.id} projectId={projectId} number={task.number} round={round} />
        ))}
        {view.standalone.length > 0 && (
          <FoldSection
            look={FOLD_ROW}
            wrapClassName="task-review-round"
            label={
              <span className="task-review-round-head">
                <span>手動登録の指摘</span>
                {standaloneUnanswered && <span className="task-review-unanswered small">{standaloneUnanswered}</span>}
                {standaloneChecked && <Tag className="task-review-checked">{standaloneChecked}</Tag>}
              </span>
            }
            count={view.standalone.length}
            open={manualFold.open}
            onToggle={manualFold.toggle}
          >
            <ul className="task-findings">
              {view.standalone.map((f) => (
                <TaskFindingRow key={f.id} projectId={projectId} number={task.number} scope="manual" finding={f} />
              ))}
            </ul>
          </FoldSection>
        )}
        {view.files.length > 0 && (
          <FoldSection look={FOLD_ROW} wrapClassName="task-review-round" label="レビューのファイル" count={view.files.length} open={legacyFold.open} onToggle={legacyFold.toggle}>
            <ul className="task-review-files">
              {view.files.map((file) => (
                <li key={file}>
                  <button type="button" className="list-item task-review-file-link" onClick={() => open({ kind: "note", projectId, path: taskFolderPath(task.folder, file) })}>
                    <FileText size={13} className="muted" aria-hidden />
                    <span>{file}</span>
                  </button>
                </li>
              ))}
            </ul>
          </FoldSection>
        )}
        {!view.waiting && view.rounds.length === 0 && view.standalone.length === 0 && view.files.length === 0 && (
          <p className="task-detail-note muted small">レビューごとの観点と、見つかった問題がここに並びます。</p>
        )}
      </Collapse>
    </div>
  );
}
