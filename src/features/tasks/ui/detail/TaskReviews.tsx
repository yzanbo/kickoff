import "./TaskReviews.css";
import { useState } from "react";
import { FileText, MessageSquareWarning, Plus } from "lucide-react";
import { taskFolderPath } from "@shared/tasks/names";
import { REVIEW_SIDE_LABELS, reviewingSideOf } from "@shared/tasks/reviews";
import type { TaskDetail } from "@shared/tasks/types";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { FOLD_ROW, FoldHead, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { useNoteList } from "@/features/notes/ui";
import { taskReviewFiles } from "@/features/tasks/ui/fileTreeModel";
import { StepProgressBar } from "@/features/tasks/ui/parts/StepProgressBar";
import { openNoteFrom, type TaskNav } from "@/features/tasks/ui/taskNav";
import { AddFindingForm } from "./AddFindingForm";
import { TaskFindingRow } from "./TaskFindingRow";
import { taskSectionFoldKey, reviewSpecialFoldKey } from "./taskFoldKeys";
import { TaskReviewFixButton } from "./TaskReviewFixButton";
import { TaskReviewRound } from "./TaskReviewRound";
import { reviewSectionSummaryOf, reviewsViewOf } from "./taskReviewsModel";

/**
 * 「レビュー指摘」の欄: 側ごとに完了したレビューの回数・未対応/全件数を見出しに表示（閉じていても読める）。レビューごと（両側）に観点と指摘を並べ、
 * 各回と各指摘の開閉を独立して保存し、実装後レビュー確認では未対応の指摘を選んで［レビュー指摘を直す］を開始できる。
 * レビュー中で回が始まる前は、AI がレビューを始めると回が出ることを添える
 */
export function TaskReviews({ nav, detail }: { nav: TaskNav; detail: TaskDetail }) {
  const { projectId } = nav;
  const { task } = detail;
  const fold = useFold("tasks", taskSectionFoldKey(projectId, task.number, "reviews"), { defaultOpen: true });
  const manualFold = useFold("tasks", reviewSpecialFoldKey(projectId, task.number, "manual"), { defaultOpen: true });
  const legacyFold = useFold("tasks", reviewSpecialFoldKey(projectId, task.number, "legacy-files"), { defaultOpen: false });
  const noteList = useNoteList(projectId, !task.folder_missing);
  const files = !task.folder_missing && noteList.data ? taskReviewFiles(noteList.data.entries, task.folder) : [];
  const summary = reviewSectionSummaryOf(task, detail.reviews, files.length);
  const view = reviewsViewOf(detail, files);
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);

  const selectable = task.state === "impl_review_checking";
  const openIdSet = new Set(detail.findings.filter((f) => f.status === "open").map((f) => f.id));
  const selectedIds = selectable ? picked.filter((id) => openIdSet.has(id)) : [];
  const selectedSet = new Set(selectedIds);
  const toggleSelect = (id: number, checked: boolean) => setPicked((prev) => (checked ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)));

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
      {/* 進み（実装後レビュー修正中は選んだ指摘、レビュー中はその側のいまの回の観点） */}
      {(task.state === "impl_review_fixing" || reviewingSideOf(task.state) !== null) && <StepProgressBar task={task} className="task-steps-bar" />}
      <Collapse open={fold.open} indent>
        {adding && <AddFindingForm projectId={projectId} number={task.number} onDone={() => setAdding(false)} />}
        {selectable && (
          <div className="task-review-fix-bar">
            <span className="muted small">
              {task.open_findings_count > 0 ? `未対応の指摘を選んで修正を開始できます（選択中 ${selectedIds.length} 件）` : "未対応の指摘はありません"}
            </span>
            <TaskReviewFixButton projectId={projectId} detail={detail} selectedIds={selectedIds} onStarted={() => setPicked([])} />
          </div>
        )}
        {task.state === "impl_review_fixing" && (
          <p className="task-detail-note muted small">
            修正対象の進み: {task.fix_selected_done}/{task.fix_selected_total} 件対応済み
          </p>
        )}
        {view.waiting && (
          <p className="task-detail-note muted small">
            {REVIEW_SIDE_LABELS[view.waiting]}の回は、まだ始まっていません（AI がレビューを始めると、ここに回が出ます）。
          </p>
        )}
        {view.rounds.map((round) => (
          <TaskReviewRound
            key={round.review.id}
            projectId={projectId}
            number={task.number}
            round={round}
            selectable={selectable}
            selectedIds={selectedSet}
            onToggleSelect={toggleSelect}
          />
        ))}
        {view.standalone.length > 0 && (
          <FoldSection look={FOLD_ROW} wrapClassName="task-review-round" label="手動登録の指摘" count={view.standalone.length} open={manualFold.open} onToggle={manualFold.toggle}>
            <ul className="task-findings">
              {view.standalone.map((f) => (
                <TaskFindingRow
                  key={f.id}
                  projectId={projectId}
                  number={task.number}
                  scope="manual"
                  finding={f}
                  selectable={selectable && f.status === "open"}
                  selected={selectedSet.has(f.id)}
                  onToggleSelect={toggleSelect}
                />
              ))}
            </ul>
          </FoldSection>
        )}
        {view.files.length > 0 && (
          <FoldSection look={FOLD_ROW} wrapClassName="task-review-round" label="レビューのファイル" count={view.files.length} open={legacyFold.open} onToggle={legacyFold.toggle}>
            <ul className="task-review-files">
              {view.files.map((file) => (
                <li key={file}>
                  <button type="button" className="list-item task-review-file-link" onClick={() => openNoteFrom(nav, taskFolderPath(task.folder, file))}>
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
