import "@/features/tasks/ui/detail/TaskReviews.css";
import { useState } from "react";
import { Plus } from "lucide-react";
import { taskPhaseOf } from "@shared/chat/chatTask";
import { checkAllViewOf, sideOfPhase, unansweredLabelOf } from "@shared/tasks/findings";
import { nameInDir, taskFolderPath } from "@shared/tasks/names";
import { REVIEW_SIDE_LABELS, type ReviewSide, type TaskReviewFinding } from "@shared/tasks/reviews";
import type { TaskDetail, TaskSummary } from "@shared/tasks/types";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { pathNaming } from "@/foundation/ui/pathNames";
import { Tag } from "@/foundation/ui/kit/Tag";
import { AddFindingForm } from "@/features/tasks/ui/detail/AddFindingForm";
import { checkAllFindings } from "@/features/tasks/ui/detail/findingActions";
import { reviewSpecialFoldKey } from "@/features/tasks/ui/detail/taskFoldKeys";
import { TaskReviewRound } from "@/features/tasks/ui/detail/TaskReviewRound";
import { DraftHoldArea, useHeldFold } from "./draftHold";
import { FileRow } from "./FileRow";
import { FindingList } from "./FindingList";
import { checkedLabelOf } from "./reviewSectionModel";
import { useSectionFold } from "./useSectionFold";
import { WorkSection } from "./WorkSection";
import type { ReviewFlowPart } from "./workFlowModel";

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
        <FindingList projectId={projectId} number={number} side={side} scope="manual" listKey={`manual-${side}`} findings={findings.map((finding) => ({ finding, movedTo: null }))} />
      </DraftHoldArea>
    </FoldSection>
  );
}

/** レビューのファイル（その側のレビューのフォルダの中のもの） */
function ReviewFiles({ projectId, task, side, files }: { projectId: number; task: TaskSummary; side: ReviewSide; files: readonly string[] }) {
  const fold = useFold("tasks", reviewSpecialFoldKey(projectId, task.number, side, "legacy-files"), { defaultOpen: false });
  return (
    <FoldSection look={FOLD_ROW} wrapClassName="task-review-round" label="レビューのファイル" count={files.length} open={fold.open} onToggle={fold.toggle}>
      <ul className="task-review-files">
        {files.map((file) => (
          <li key={file}>
            <FileRow projectId={projectId} task={task} path={file} label={pathNaming.label(taskFolderPath(task.folder, file)) ?? nameInDir(file)} />
          </li>
        ))}
      </ul>
    </FoldSection>
  );
}

/** 直す指摘を選ぶ行（［〇〇の未対応をすべてチェック］。直すボタンは「次にやること」の枠）。直す範囲は両方の側にまたがるので、いま作業している側の欄にだけ出す */
function FixBar({ projectId, detail }: { projectId: number; detail: TaskDetail }) {
  const { task } = detail;
  const checkAll = checkAllViewOf(task.state, detail.findings);
  if (!checkAll) return null;
  return (
    <div className="task-review-fix-bar">
      <button type="button" className="btn" data-size="xs" onClick={() => void checkAllFindings(projectId, task.number, !checkAll.allChecked)}>
        {checkAll.label}
      </button>
    </div>
  );
}

/**
 * 「仕様レビュー」「実装後レビュー」の欄（側 side のレビューの回・手動登録の指摘・レビューのファイル）。見出しに、修正中は直す指摘の進み、レビュー中は観点の進み、
 * ほかは未対応の数を出す。まだレビューしていなくても、見出しの＋で気づいたことを先に書いておける
 */
export function ReviewSection({ projectId, detail, side, part }: { projectId: number; detail: TaskDetail; side: ReviewSide; part: ReviewFlowPart }) {
  const { task } = detail;
  const { view, files } = part;
  const fold = useSectionFold(projectId, task, part.section, part.defaultOpen);
  const [adding, setAdding] = useState(false);
  // まだ何もない欄では、足す欄を初めから出す（書きかけたら adding にして、AI が回を始めても足す欄を残す）
  const empty = !view.waiting && view.facts.filled === false;
  return (
    <WorkSection
      section={part.section}
      head={part.head}
      fold={fold}
      actions={
        <IconButton
          icon={Plus}
          size="sm"
          iconSize={13}
          label={`${REVIEW_SIDE_LABELS[side]}の指摘を登録する`}
          onClick={() => {
            // まだ何もない欄は、足す欄がいつも出ているので閉じない（閉じたことにすると、回が始まったときに書きかけごと消える）
            setAdding(empty || !fold.open || !adding);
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
        <TaskReviewRound key={round.review.id} projectId={projectId} task={task} round={round} />
      ))}
      {view.standalone.length > 0 && <ManualFindings projectId={projectId} number={task.number} side={side} findings={view.standalone} />}
      {files !== null && files.length > 0 && <ReviewFiles projectId={projectId} task={task} side={side} files={files} />}
    </WorkSection>
  );
}
