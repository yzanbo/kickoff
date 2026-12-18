import "./TaskReviews.css";
import { useState } from "react";
import { FileText, MessageSquareWarning, Plus } from "lucide-react";
import { taskFolderPath } from "@shared/tasks/names";
import type { TaskReviewFinding } from "@shared/tasks/reviews";
import { TASK_NAME_MAX, TASK_REF_TARGET_MAX, TASK_TEXT_MAX, type TaskDetail } from "@shared/tasks/types";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { FOLD_ROW, FoldHead, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { formatDayTime, formatFullDateTime } from "@/foundation/ui/lib/time";
import { useNoteList } from "@/features/notes/ui";
import { tasksApi } from "@/features/tasks/ui/api";
import { taskReviewFiles } from "@/features/tasks/ui/fileTreeModel";
import { StepProgressBar } from "@/features/tasks/ui/parts/StepProgressBar";
import { putTaskDetail } from "@/features/tasks/ui/stores";
import { openNoteFrom, type TaskNav } from "@/features/tasks/ui/taskNav";
import { TaskFindingRow } from "./TaskFindingRow";
import { taskSectionFoldKey, reviewRoundFoldKey, reviewSpecialFoldKey } from "./taskFoldKeys";
import { TaskReviewFixButton } from "./TaskReviewFixButton";
import { reviewSectionSummaryOf, reviewsViewOf, type ReviewRoundView } from "./taskReviewsModel";

const addFailed = reportFailure("レビュー指摘を登録できませんでした");

/** 手動でレビュー指摘を登録するインラインフォーム（旧タスクや人からの補足指摘用） */
function AddFindingForm({ projectId, number, onDone }: { projectId: number; number: number; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [evidence, setEvidence] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const trimmed = title.trim();
    if (!trimmed) {
      setError("タイトルを書いてください");
      return;
    }
    setSaving(true);
    setError(null);
    await tasksApi("POST /api/projects/:projectId/tasks/:number/findings", {
      params: { projectId, number },
      body: { title: trimmed, body: body.trim(), evidence: evidence.trim() || null },
    })
      .then((d) => {
        putTaskDetail(projectId, d);
        onDone();
      }, (err) => {
        addFailed(err);
      })
      .finally(() => setSaving(false));
  };

  return (
    <form
      className="task-review-add-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <input type="text" value={title} maxLength={TASK_NAME_MAX} placeholder="指摘のタイトル" aria-label="指摘のタイトル" onChange={(e) => setTitle(e.target.value)} />
      <textarea rows={2} value={body} maxLength={TASK_TEXT_MAX} placeholder="詳細（任意）" aria-label="指摘の詳細" onChange={(e) => setBody(e.target.value)} />
      <input type="text" value={evidence} maxLength={TASK_REF_TARGET_MAX} placeholder="根拠（ファイル・行など、任意）" aria-label="指摘の根拠" onChange={(e) => setEvidence(e.target.value)} />
      <ErrorText message={error ?? undefined} />
      <div className="task-review-add-actions">
        <button type="submit" className="btn btn-primary" data-size="xs" disabled={saving}>
          登録
        </button>
        <button type="button" className="btn" data-size="xs" onClick={onDone}>
          閉じる
        </button>
      </div>
    </form>
  );
}

/** 完了したレビューの回 1 件（独立して開閉を保存する） */
function CompletedReviewRound({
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
  const { review, findings, label, countLabel, defaultOpen } = round;
  const fold = useFold("tasks", reviewRoundFoldKey(projectId, number, review.review_number), { defaultOpen });
  return (
    <FoldSection
      look={FOLD_ROW}
      wrapClassName="task-review-round"
      label={
        <span className="task-review-round-head">
          <span>{label}</span>
          {review.completed_at && (
            <span className="muted small" data-tip={formatFullDateTime(review.completed_at)}>
              {formatDayTime(review.completed_at)}
            </span>
          )}
          <span className="muted small">{countLabel}</span>
        </span>
      }
      open={fold.open}
      onToggle={fold.toggle}
    >
      {findings.length === 0 ? (
        <p className="task-detail-note muted small">{review.finding_count === null ? "この回の指摘数の記録はありません。" : "この回では指摘なし"}</p>
      ) : (
        <ul className="task-findings">
          {findings.map((f) => (
            <TaskFindingRow
              key={f.id}
              projectId={projectId}
              number={number}
              scope={`rev-${review.review_number}`}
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

/** 進行中のレビュー回（独立して開閉を保存、既定は開く） */
function ActiveReviewRound({ projectId, number, reviewNumber, label, findings }: { projectId: number; number: number; reviewNumber: number; label: string; findings: readonly TaskReviewFinding[] }) {
  const fold = useFold("tasks", reviewRoundFoldKey(projectId, number, reviewNumber), { defaultOpen: true });
  return (
    <FoldSection look={FOLD_ROW} wrapClassName="task-review-round" label={label} open={fold.open} onToggle={fold.toggle}>
      {findings.length === 0 ? (
        <p className="task-detail-note muted small">まだ指摘は登録されていません。</p>
      ) : (
        <ul className="task-findings">
          {findings.map((f) => (
            <TaskFindingRow key={f.id} projectId={projectId} number={number} scope={`rev-${reviewNumber}`} finding={f} selectable={false} selected={false} onToggleSelect={() => undefined} />
          ))}
        </ul>
      )}
    </FoldSection>
  );
}

/**
 * 「レビュー指摘」の欄: タスク全体で完了したレビュー回数・未対応/全件数を見出しに表示（閉じていても読める）。
 * 各回と各指摘の開閉を独立して保存し、実装後レビュー確認では未対応の指摘を選んで［レビュー指摘を直す］を開始できる
 */
export function TaskReviews({ nav, detail }: { nav: TaskNav; detail: TaskDetail }) {
  const { projectId } = nav;
  const { task } = detail;
  const fold = useFold("tasks", taskSectionFoldKey(projectId, task.number, "reviews"), { defaultOpen: true });
  const manualFold = useFold("tasks", reviewSpecialFoldKey(projectId, task.number, "manual"), { defaultOpen: true });
  const legacyFold = useFold("tasks", reviewSpecialFoldKey(projectId, task.number, "legacy-files"), { defaultOpen: false });
  const noteList = useNoteList(projectId, !task.folder_missing);
  const legacyFiles = !task.folder_missing && noteList.data ? taskReviewFiles(noteList.data.entries, task.folder) : [];
  const summary = reviewSectionSummaryOf(task, legacyFiles.length);
  const view = reviewsViewOf(detail, legacyFiles);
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
            <span className="task-review-head-meta muted small">{summary.completedLabel}</span>
            <span className="task-review-head-meta muted small">{summary.findingLabel}</span>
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
      {task.state === "impl_review_fixing" && <StepProgressBar task={task} className="task-steps-bar" />}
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
        {view.active && (
          <ActiveReviewRound
            projectId={projectId}
            number={task.number}
            reviewNumber={view.active.review.review_number}
            label={view.active.label}
            findings={view.active.findings}
          />
        )}
        {view.completed.map((round) => (
          <CompletedReviewRound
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
        {view.legacyFiles.length > 0 && (
          <FoldSection look={FOLD_ROW} wrapClassName="task-review-round" label="過去のレビュー資料" count={view.legacyFiles.length} open={legacyFold.open} onToggle={legacyFold.toggle}>
            <ul className="task-review-files">
              {view.legacyFiles.map((file) => (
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
        {!view.active && view.completed.length === 0 && view.standalone.length === 0 && view.legacyFiles.length === 0 && (
          <p className="task-detail-note muted small">レビューで見つかった問題と過去のレビュー履歴がここに並びます。</p>
        )}
      </Collapse>
    </div>
  );
}
