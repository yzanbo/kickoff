import "./TaskSteps.css";
import { ChevronDown, ChevronRight, Trash2 } from "lucide-react";
import { REVIEW_SIDE_LABELS, type TaskReview, type TaskReviewViewpoint } from "@shared/tasks/reviews";
import { ACTOR_LABELS, TASK_TEXT_MAX } from "@shared/tasks/types";
import { matchKeyOf } from "@/foundation/ui/commands";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { fieldKeys } from "@/foundation/ui/kit/keys";
import { formatDayTime, formatFullDateTime } from "@/foundation/ui/lib/time";
import { AddDraftSaveNotice } from "./AddDraftSaveNotice";
import { StepTextEditor } from "./StepTextEditor";
import { viewpointRowFoldKey } from "./taskFoldKeys";
import type { ViewpointGroupView } from "./sections/reviewSectionModel";
import { stepDisplayOf } from "./taskStepsModel";
import { useReviewViewpoints, type ReviewViewpointsState } from "./useReviewViewpoints";

/** 観点 1 行（ステップの行と同じ見た目。チェック・文を押して直す・消す。複数行の 2 行目以降とチェックした人・時刻は開いて見る） */
function ViewpointRow({ projectId, number, s, viewpoint }: { projectId: number; number: number; s: ReviewViewpointsState; viewpoint: TaskReviewViewpoint }) {
  const checked = viewpoint.checked_at !== null;
  const editing = s.editing === viewpoint.id;
  const display = stepDisplayOf(viewpoint);
  const fold = useFold("tasks", viewpointRowFoldKey(projectId, number, viewpoint.id), { defaultOpen: false });
  const by = viewpoint.checked_at ? ACTOR_LABELS[viewpoint.checked_by ?? "user"] : null;
  return (
    <li className="task-step-item" data-checked={checked || undefined}>
      <div className="task-step" data-editing={editing || undefined}>
        <input
          type="checkbox"
          className="task-step-check"
          checked={checked}
          aria-label={checked ? `観点「${display.title}」のチェックを外す` : `観点「${display.title}」をチェックする`}
          onChange={(e) => s.toggle(viewpoint, e.target.checked)}
        />
        {display.hasDetails ? (
          <button
            type="button"
            className="task-step-toggle"
            aria-expanded={fold.open}
            aria-label={fold.open ? `「${display.title}」の詳細を閉じる` : `「${display.title}」の詳細を開く`}
            onClick={fold.toggle}
          >
            {fold.open ? <ChevronDown size={12} aria-hidden /> : <ChevronRight size={12} aria-hidden />}
          </button>
        ) : (
          <span className="task-step-toggle-spacer" aria-hidden />
        )}
        {editing ? (
          <StepTextEditor className="task-step-field" initial={viewpoint.text} maxLength={TASK_TEXT_MAX} onSubmit={(text) => s.saveText(viewpoint, text)} onCancel={() => s.setEditing(null)} />
        ) : (
          <button type="button" className="task-step-text" data-tip="押して直す" onClick={() => s.setEditing(viewpoint.id)}>
            <span className="task-step-label">{display.title}</span>
          </button>
        )}
        {viewpoint.checked_at && by && !fold.open && (
          <span className="task-step-by muted small" data-tip={`${by}が ${formatFullDateTime(viewpoint.checked_at)} にチェック`}>
            {by}・{formatDayTime(viewpoint.checked_at)}
          </span>
        )}
        <IconButton icon={Trash2} size="xs" iconSize={12} label="観点を消す" onClick={() => s.remove(viewpoint)} />
      </div>
      {display.hasDetails && fold.open && (
        <div className="task-step-details small">
          {display.body && <p className="task-step-body">{display.body}</p>}
          {viewpoint.checked_at && by && (
            <span className="task-step-check-record muted">
              {by}が {formatFullDateTime(viewpoint.checked_at)} にチェック
            </span>
          )}
        </div>
      )}
    </li>
  );
}

/** レビューの 1 つの部分の観点（実装後レビューは「コード」「仕様」の見出しを付ける）と、足す欄 */
export function ReviewViewpoints({ projectId, number, review, group }: { projectId: number; number: number; review: TaskReview; group: ViewpointGroupView }) {
  const s = useReviewViewpoints(projectId, number, review.id, group.part);
  const where = group.head ?? REVIEW_SIDE_LABELS[review.side];
  return (
    <div className="task-review-part">
      {group.head && <div className="task-review-part-head muted small">{group.head}</div>}
      {group.viewpoints.length > 0 && (
        <ol className="task-steps">
          {group.viewpoints.map((v) => (
            <ViewpointRow key={v.id} projectId={projectId} number={number} s={s} viewpoint={v} />
          ))}
        </ol>
      )}
      <input
        type="text"
        className="task-step-add"
        value={s.draft}
        readOnly={s.saving}
        aria-busy={s.saving || undefined}
        maxLength={TASK_TEXT_MAX}
        placeholder={`＋ ${where}の観点を足す（Enter）`}
        aria-label={`${where}の観点を足す`}
        onChange={(e) => s.setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (s.saving || !matchKeyOf(e, fieldKeys.commit)) return;
          e.preventDefault();
          s.add();
        }}
      />
      {s.saveFailed && <AddDraftSaveNotice />}
    </div>
  );
}
