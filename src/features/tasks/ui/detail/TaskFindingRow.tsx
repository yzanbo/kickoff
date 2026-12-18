import { ChevronDown, ChevronRight } from "lucide-react";
import { FINDING_ENTRY_KIND_LABELS, FINDING_STATUS_LABELS, reviewTitle, type FindingStatus, type TaskReviewFinding } from "@shared/tasks/reviews";
import { ACTOR_LABELS, TASK_TEXT_MAX } from "@shared/tasks/types";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { prompt, reportFailure } from "@/foundation/ui/kit/ask";
import { formatDayTime, formatFullDateTime } from "@/foundation/ui/lib/time";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";
import { findingRowFoldKey } from "./taskFoldKeys";

const failed = reportFailure("レビュー指摘を更新できませんでした");

/** レビュー指摘 1 行（開閉ボタン・修正対象チェック・状態変更は別操作。閉じていてもタイトルと状態が見える） */
export function TaskFindingRow({
  projectId,
  number,
  scope,
  finding,
  selectable,
  selected,
  onToggleSelect,
}: {
  projectId: number;
  number: number;
  scope: string;
  finding: TaskReviewFinding;
  selectable: boolean;
  selected: boolean;
  onToggleSelect: (findingId: number, checked: boolean) => void;
}) {
  const fold = useFold("tasks", findingRowFoldKey(projectId, number, scope, finding.id), { defaultOpen: false });
  const params = { projectId, number, findingId: finding.id };

  const updateStatus = async (status: FindingStatus) => {
    const isDismiss = status === "wont_fix";
    const isFixed = status === "fixed";
    const title = isDismiss ? "見送りの理由" : isFixed ? "修正済みとして記録" : "未対応に戻す";
    const answer = await prompt({
      title,
      label: finding.title,
      initial: "",
      optional: !isDismiss,
      maxLength: TASK_TEXT_MAX,
      confirmLabel: FINDING_STATUS_LABELS[status],
    });
    if (!answer) return;
    const note = answer.value.trim() || null;
    if (isDismiss && !note) return;
    await tasksApi("PATCH /api/projects/:projectId/tasks/:number/findings/:findingId", {
      params,
      body: { status, note },
    }).then((d) => putTaskDetail(projectId, d), failed);
  };

  return (
    <li className="task-finding-item" data-status={finding.status}>
      <div className="task-finding-row">
        {selectable && (
          <input
            type="checkbox"
            className="task-finding-select"
            checked={selected}
            aria-label={`「${finding.title}」を修正対象に選ぶ`}
            onChange={(e) => onToggleSelect(finding.id, e.target.checked)}
          />
        )}
        <button
          type="button"
          className="task-finding-toggle"
          aria-expanded={fold.open}
          aria-label={fold.open ? `「${finding.title}」の詳細を閉じる` : `「${finding.title}」の詳細を開く`}
          onClick={fold.toggle}
        >
          {fold.open ? <ChevronDown size={12} aria-hidden /> : <ChevronRight size={12} aria-hidden />}
        </button>
        <span className="task-finding-title">{finding.title}</span>
        {finding.selected_for_fix && <span className="task-finding-badge task-finding-target small">修正対象</span>}
        <span className="task-finding-badge small" data-status={finding.status}>
          {FINDING_STATUS_LABELS[finding.status]}
        </span>
      </div>
      {fold.open && (
        <div className="task-finding-details small">
          {finding.body && <p className="task-finding-body">{finding.body}</p>}
          {finding.evidence && <p className="task-finding-meta muted">根拠: {finding.evidence}</p>}
          {finding.resolution && (
            <p className="task-finding-meta">
              {finding.status === "wont_fix" ? "見送り理由" : "修正内容"}: {finding.resolution}
            </p>
          )}
          {finding.entries.length > 0 && (
            <ul className="task-finding-history muted">
              {finding.entries.map((entry) => (
                <li key={entry.id} data-tip={formatFullDateTime(entry.created_at)}>
                  <span>
                    {entry.review_side !== null && entry.review_number !== null ? `${reviewTitle(entry.review_side, entry.review_number)}で` : ""}
                    {FINDING_ENTRY_KIND_LABELS[entry.kind]}
                    （{ACTOR_LABELS[entry.actor]}・{formatDayTime(entry.created_at)}）
                  </span>
                  {entry.note && <span>: {entry.note}</span>}
                </li>
              ))}
            </ul>
          )}
          <div className="task-finding-actions">
            {finding.status === "open" ? (
              <>
                <button type="button" className="btn" data-size="xs" onClick={() => void updateStatus("fixed")}>
                  修正済み…
                </button>
                <button type="button" className="btn" data-size="xs" onClick={() => void updateStatus("wont_fix")}>
                  見送り…
                </button>
              </>
            ) : (
              <button type="button" className="btn" data-size="xs" onClick={() => void updateStatus("open")}>
                未対応に戻す…
              </button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}
