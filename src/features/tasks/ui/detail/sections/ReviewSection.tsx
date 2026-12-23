import "@/features/tasks/ui/detail/TaskReviews.css";
import { useState } from "react";
import { FileText, Plus } from "lucide-react";
import { taskPhaseOf } from "@shared/chat/chatTask";
import type { SideCounts } from "@shared/tasks/findingHome";
import { checkAllViewOf, checkedFixIdsOf, sideOfPhase, unansweredLabelOf } from "@shared/tasks/findings";
import { taskFolderPath } from "@shared/tasks/names";
import { REVIEW_SIDE_LABELS, type ReviewSide, type TaskReviewFinding } from "@shared/tasks/reviews";
import { fixButtonOf } from "@shared/tasks/startButtons";
import type { TaskDetail, TaskSummary } from "@shared/tasks/types";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { Tag } from "@/foundation/ui/kit/Tag";
import { useOpen } from "@/foundation/ui/navigation/openScope";
import { useNoteList } from "@/features/notes/ui";
import { taskReviewFiles } from "@/features/tasks/ui/fileTreeModel";
import { AddFindingForm } from "@/features/tasks/ui/detail/AddFindingForm";
import { checkAllFindings } from "@/features/tasks/ui/detail/findingActions";
import { TaskFindingRow } from "@/features/tasks/ui/detail/TaskFindingRow";
import { reviewSpecialFoldKey } from "@/features/tasks/ui/detail/taskFoldKeys";
import { TaskReviewFixButton } from "@/features/tasks/ui/detail/TaskReviewFixButton";
import { TaskReviewRound } from "@/features/tasks/ui/detail/TaskReviewRound";
import { DraftHoldArea, useHeldFold } from "./draftHold";
import { checkedLabelOf, reviewSectionViewOf } from "./reviewSectionModel";
import { useSectionFold } from "./useSectionFold";
import { WorkSection } from "./WorkSection";
import { sectionHeadOf, workSectionOpens, type WorkSection as WorkSectionId } from "./workSectionModel";

const SECTIONS: Record<ReviewSide, WorkSectionId> = { spec: "spec_review", impl: "impl_review" };

/** 手動登録の指摘（レビューの外で人が足したもの・回が始まる前に足したもの） */
function ManualFindings({ projectId, number, side, findings }: { projectId: number; number: number; side: ReviewSide; findings: readonly TaskReviewFinding[] }) {
  const fold = useHeldFold(useFold("tasks", reviewSpecialFoldKey(projectId, number, side, "manual"), { defaultOpen: true }));
  const unanswered = unansweredLabelOf(findings);
  const checked = checkedLabelOf(findings);
  return (
    <FoldSection
      look={FOLD_ROW}
      wrapClassName="task-review-round"
      label={
        <span className="task-review-round-head">
          <span>手動登録の指摘</span>
          {unanswered && <span className="task-review-unanswered small">{unanswered}</span>}
          {checked && <Tag className="task-review-checked">{checked}</Tag>}
        </span>
      }
      count={findings.length}
      open={fold.open}
      onToggle={fold.toggle}
    >
      <DraftHoldArea hold={fold.hold}>
        <ul className="task-findings">
          {findings.map((f) => (
            <TaskFindingRow key={f.id} projectId={projectId} number={number} scope="manual" side={side} finding={f} />
          ))}
        </ul>
      </DraftHoldArea>
    </FoldSection>
  );
}

/** レビューのファイル（タスクのフォルダの直下の、その側の AI のレビューのファイル） */
function ReviewFiles({ projectId, task, side, files }: { projectId: number; task: TaskSummary; side: ReviewSide; files: readonly string[] }) {
  const open = useOpen();
  const fold = useFold("tasks", reviewSpecialFoldKey(projectId, task.number, side, "legacy-files"), { defaultOpen: false });
  return (
    <FoldSection look={FOLD_ROW} wrapClassName="task-review-round" label="レビューのファイル" count={files.length} open={fold.open} onToggle={fold.toggle}>
      <ul className="task-review-files">
        {files.map((file) => (
          <li key={file}>
            <button type="button" className="list-item task-review-file-link" onClick={() => open({ kind: "note", projectId, path: taskFolderPath(task.folder, file) })}>
              <FileText size={13} className="muted" aria-hidden />
              <span>{file}</span>
            </button>
          </li>
        ))}
      </ul>
    </FoldSection>
  );
}

/** 直す指摘を選ぶ行（［〇〇の未対応をすべてチェック］と、確認の状態の直すボタン）。直す範囲は両方の側にまたがるので、いま作業している側の欄にだけ出す */
function FixBar({ projectId, detail }: { projectId: number; detail: TaskDetail }) {
  const { task } = detail;
  const checkAll = checkAllViewOf(task.state, detail.findings);
  const fixButton = fixButtonOf(task.state);
  if (!checkAll && !fixButton) return null;
  return (
    <div className="task-review-fix-bar">
      {checkAll ? (
        <button type="button" className="btn" data-size="xs" onClick={() => void checkAllFindings(projectId, task.number, !checkAll.allChecked)}>
          {checkAll.label}
        </button>
      ) : (
        <span className="muted small">未対応の指摘はありません</span>
      )}
      {fixButton && <TaskReviewFixButton projectId={projectId} detail={detail} button={fixButton} selectedIds={checkedFixIdsOf(task.state, detail.findings)} />}
    </div>
  );
}

/**
 * 「仕様レビュー」「実装後レビュー」の欄（側 side のレビューの回・手動登録の指摘・レビューのファイル）。見出しに、修正中は直す指摘の進み、レビュー中は観点の進み、
 * ほかは未対応の数を出す。まだレビューしていなくても、見出しの＋で気づいたことを先に書いておける
 */
export function ReviewSection({ projectId, detail, side, counts }: { projectId: number; detail: TaskDetail; side: ReviewSide; counts: Record<ReviewSide, SideCounts> }) {
  const { task } = detail;
  const section = SECTIONS[side];
  const noteList = useNoteList(projectId, !task.folder_missing);
  const files = task.folder_missing ? [] : noteList.data ? taskReviewFiles(noteList.data.entries, task.folder, side) : null;
  const view = reviewSectionViewOf(detail, side, counts[side], files === null ? null : files.length > 0);
  const fold = useSectionFold(projectId, task, section, workSectionOpens(section, task.state, counts));
  const [adding, setAdding] = useState(false);
  // まだ何もない欄では、足す欄を初めから出す（書きかけたら adding にして、AI が回を始めても足す欄を残す）
  const empty = !view.waiting && view.facts.filled === false;
  return (
    <WorkSection
      section={section}
      head={sectionHeadOf(section, task.state, view.facts, view.note)}
      fold={fold}
      actions={
        <IconButton
          icon={Plus}
          size="sm"
          iconSize={13}
          label={`${REVIEW_SIDE_LABELS[side]}の指摘を登録する`}
          onClick={() => {
            setAdding(fold.open ? !adding : true);
            if (!fold.open) fold.set(true);
          }}
        />
      }
    >
      {empty && <p className="task-detail-note muted small">気づいたことを、先に書いておけます。</p>}
      {(adding || empty) && (
        <AddFindingForm projectId={projectId} number={task.number} side={side} closable={!empty} onEdit={() => setAdding(true)} onDone={() => setAdding(false)} />
      )}
      {side === sideOfPhase(taskPhaseOf(task.state)) && <FixBar projectId={projectId} detail={detail} />}
      {view.waiting && (
        <p className="task-detail-note muted small">{REVIEW_SIDE_LABELS[side]}の回は、まだ始まっていません（AI がレビューを始めると、ここに回が出ます）。</p>
      )}
      {view.rounds.map((round) => (
        <TaskReviewRound key={round.review.id} projectId={projectId} number={task.number} round={round} />
      ))}
      {view.standalone.length > 0 && <ManualFindings projectId={projectId} number={task.number} side={side} findings={view.standalone} />}
      {files !== null && files.length > 0 && <ReviewFiles projectId={projectId} task={task} side={side} files={files} />}
    </WorkSection>
  );
}
