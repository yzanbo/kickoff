import { useState } from "react";
import { REVIEW_PART_LABELS, REVIEW_PARTS, type ReviewPart, type ReviewSide } from "@shared/tasks/reviews";
import { TASK_NAME_MAX, TASK_REF_TARGET_MAX, TASK_TEXT_MAX } from "@shared/tasks/types";
import { reportFailure } from "@/foundation/ui/kit/ask";
import { ErrorText } from "@/foundation/ui/kit/ErrorText";
import { Segmented } from "@/foundation/ui/kit/Segmented";
import { tasksApi } from "@/features/tasks/ui/api";
import { putTaskDetail } from "@/features/tasks/ui/stores";
import { useDraftHold } from "./sections/draftHold";

const addFailed = reportFailure("レビュー指摘を登録できませんでした");

const PART_OPTIONS = REVIEW_PARTS.map((part) => ({ value: part, label: REVIEW_PART_LABELS[part] }));

/**
 * 手動でレビュー指摘を登録するインラインフォーム（人からの補足指摘用。その側のレビュー中で回が始まっていれば、その回に紐づく）。側は欄で決まり、
 * 実装側では部分（最初はコード）を選ぶ。足した指摘は「AI に任せてよい」で ☑ 付き（人が足すのは、たいてい直してほしいときなので）
 */
export function AddFindingForm({
  projectId,
  number,
  side,
  closable,
  onEdit,
  onDone,
}: {
  projectId: number;
  number: number;
  side: ReviewSide;
  /** ［閉じる］を出すか（欄に何もなく、いつも出しておくなら出さない） */
  closable: boolean;
  /** 書き始めた・書き直した */
  onEdit: () => void;
  onDone: () => void;
}) {
  const withPart = side === "impl";
  const [part, setPart] = useState<ReviewPart>("code");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [evidence, setEvidence] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useDraftHold([title, body, evidence].some((text) => text.trim() !== ""));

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
      body: { title: trimmed, body: body.trim(), evidence: evidence.trim() || null, side, ...(withPart ? { part } : {}) },
    })
      .then((d) => {
        putTaskDetail(projectId, d);
        setTitle("");
        setBody("");
        setEvidence("");
        onDone();
      }, (err) => {
        addFailed(err);
      })
      .finally(() => setSaving(false));
  };

  return (
    <form
      className="task-review-add-form"
      onInput={onEdit}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {withPart && (
        <div className="task-review-add-part">
          <span className="muted small">部分</span>
          <Segmented<ReviewPart> size="sm" label="指摘の部分" value={part} options={PART_OPTIONS} onChange={setPart} />
        </div>
      )}
      <input type="text" value={title} maxLength={TASK_NAME_MAX} placeholder="指摘のタイトル" aria-label="指摘のタイトル" onChange={(e) => setTitle(e.target.value)} />
      <textarea rows={2} value={body} maxLength={TASK_TEXT_MAX} placeholder="詳細（任意）" aria-label="指摘の詳細" onChange={(e) => setBody(e.target.value)} />
      <input type="text" value={evidence} maxLength={TASK_REF_TARGET_MAX} placeholder="根拠（ファイル・行など、任意）" aria-label="指摘の根拠" onChange={(e) => setEvidence(e.target.value)} />
      <ErrorText message={error ?? undefined} />
      <div className="task-review-add-actions">
        <button type="submit" className="btn btn-primary" data-size="xs" disabled={saving}>
          登録
        </button>
        {closable && (
          <button type="button" className="btn" data-size="xs" onClick={onDone}>
            閉じる
          </button>
        )}
      </div>
    </form>
  );
}
