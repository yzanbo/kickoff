import "./TaskFindingRow.css";
import { ChevronDown, ChevronRight } from "lucide-react";
import { findingChipLabel, isUnanswered, resolutionHeadOf } from "@shared/tasks/findings";
import { FINDING_ENTRY_KIND_LABELS, FINDING_STATUS_LABELS, REVIEW_PART_LABELS, reviewTitle, type ReviewSide, type TaskReviewFinding } from "@shared/tasks/reviews";
import { ACTOR_LABELS } from "@shared/tasks/types";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { Tag, TagButton } from "@/foundation/ui/kit/Tag";
import { formatDayTime, formatFullDateTime } from "@/foundation/ui/lib/time";
import { changeFindingStatus, setFindingChecked, toggleFindingChip, type FindingTarget } from "./findingActions";
import { FindingQuestion } from "./FindingQuestion";
import { DraftHoldArea, useHeldFold } from "./sections/draftHold";
import { findingRowFoldKey } from "./taskFoldKeys";

/** 開いたときの中身: 詳しい中身・根拠・部分（実装側）・問いと答え・直した中身（見送り理由はどこで決めたかを添える）・経緯・状態を変えるボタン（readOnly なら答える欄とボタンを出さない） */
function FindingDetails({ t, readOnly }: { t: FindingTarget; readOnly: boolean }) {
  const f = t.finding;
  return (
    <div className="task-finding-details small">
      {f.body && <p className="task-finding-body">{f.body}</p>}
      {f.evidence && <p className="task-finding-meta muted">根拠: {f.evidence}</p>}
      {f.part !== null && <p className="task-finding-meta muted">部分: {REVIEW_PART_LABELS[f.part]}</p>}
      {!readOnly && <FindingQuestion t={t} />}
      {f.resolution && (
        <p className="task-finding-meta">
          {resolutionHeadOf(f)}: {f.resolution}
        </p>
      )}
      {f.entries.length > 0 && (
        <ul className="task-finding-history muted">
          {f.entries.map((entry) => (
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
      {!readOnly && (
        <div className="task-finding-actions">
          {f.status === "open" ? (
            <>
              <button type="button" className="btn" data-size="xs" onClick={() => void changeFindingStatus(t, "fixed")}>
                修正済み…
              </button>
              <button type="button" className="btn" data-size="xs" onClick={() => void changeFindingStatus(t, "wont_fix")}>
                見送り…
              </button>
            </>
          ) : (
            <button type="button" className="btn" data-size="xs" onClick={() => void changeFindingStatus(t, "open")}>
              未対応に戻す…
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * レビュー指摘 1 行: ☑（未対応だけ。人はどの状態でも付け外しできる）・開閉・タイトル・「仕様レビュー」のバッジ（実装後レビューの欄の中の、仕様側の指摘）・チップ（未対応だけ。押すと
 * 付け替える。☑ はそのまま）・状態のバッジ。閉じていてもタイトルと状態が見える。まだ答えていない「人の判断が要る」指摘は、答える欄が見えるよう初めは開く。
 * もう一度挙がってほかの所で数えている指摘（movedTo）は、行き先だけを添えて薄く残す（☑ と答えは、いま数えている所の 1 か所で付ける）
 */
export function TaskFindingRow({
  projectId,
  number,
  scope,
  side,
  finding,
  movedTo = null,
}: {
  projectId: number;
  number: number;
  scope: string;
  /** 並べている欄の側 */
  side: ReviewSide;
  finding: TaskReviewFinding;
  movedTo?: string | null;
}) {
  const moved = movedTo !== null;
  const fold = useHeldFold(useFold("tasks", findingRowFoldKey(projectId, number, scope, finding.id), { defaultOpen: !moved && isUnanswered(finding) }));
  const t: FindingTarget = { projectId, number, finding };
  const open = finding.status === "open" && !moved;
  const chip = findingChipLabel(finding.needs_human);
  return (
    <li className="task-finding-item" data-status={finding.status} data-moved={moved || undefined}>
      <div className="task-finding-row">
        {open ? (
          <input
            type="checkbox"
            className="task-finding-select"
            checked={finding.selected_for_fix}
            aria-label={finding.selected_for_fix ? `「${finding.title}」の ☑ を外す（直さない）` : `「${finding.title}」に ☑ を付ける（直す）`}
            data-tip={finding.selected_for_fix ? "☑ を外す（直さない）" : "☑ を付ける（直す）"}
            onChange={(e) => void setFindingChecked(t, e.target.checked)}
          />
        ) : (
          <span className="task-finding-select-spacer" aria-hidden />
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
        <span className="task-finding-tags">
          {finding.side === "spec" && side === "impl" && !moved && <Tag className="task-finding-spec">仕様レビュー</Tag>}
          {open && (
            <TagButton
              className="task-finding-chip"
              data-human={finding.needs_human || undefined}
              aria-label={`「${finding.title}」のチップ: ${chip}（押して付け替える）`}
              data-tip={`押して「${findingChipLabel(!finding.needs_human)}」に付け替える（☑ はそのまま）`}
              onClick={() => void toggleFindingChip(t)}
            >
              {chip}
            </TagButton>
          )}
          {moved ? (
            <span className="muted small">{movedTo}</span>
          ) : (
            <span className="task-finding-badge small" data-status={finding.status}>
              {FINDING_STATUS_LABELS[finding.status]}
            </span>
          )}
        </span>
      </div>
      {fold.open && (
        <DraftHoldArea hold={fold.hold}>
          <FindingDetails t={t} readOnly={moved} />
        </DraftHoldArea>
      )}
    </li>
  );
}
