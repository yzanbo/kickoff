import "./TaskSteps.css";
import { GripVertical, ListChecks, Trash2 } from "lucide-react";
import { stepProgress } from "@shared/tasks/flow";
import { ACTOR_LABELS, TASK_TEXT_MAX, type TaskDetail, type TaskStep } from "@shared/tasks/types";
import { matchKeyOf } from "@/foundation/ui/commands";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { InlineName } from "@/foundation/ui/kit/InlineName";
import { fieldKeys } from "@/foundation/ui/kit/keys";
import { formatDayTime, formatFullDateTime } from "@/foundation/ui/lib/time";
import { useTaskSteps, type TaskStepsState } from "./useTaskSteps";

/** ステップ 1 行（つまみ・チェック・文（押すとその場で直す）・最後の行は完了条件・誰がいつチェックしたか・消す） */
function StepRow({ s, step, last }: { s: TaskStepsState; step: TaskStep; last: boolean }) {
  const checked = step.checked_at !== null;
  const editing = s.editing === step.id;
  return (
    <li className="task-step" data-checked={checked || undefined} {...(editing ? {} : s.drag.itemProps(step.id))}>
      <GripVertical className="task-step-grip muted" size={12} aria-hidden />
      <input type="checkbox" className="task-step-check" checked={checked} aria-label={checked ? `「${step.text}」のチェックを外す` : `「${step.text}」をチェックする`} onChange={(e) => s.toggle(step, e.target.checked)} />
      {editing ? (
        <InlineName className="task-step-field" initial={step.text} maxLength={TASK_TEXT_MAX} onSubmit={(text) => s.saveText(step, text)} onCancel={() => s.setEditing(null)} />
      ) : (
        <button type="button" className="task-step-text" data-tip="押して直す" onClick={() => s.setEditing(step.id)}>
          <span className="task-step-label">{step.text}</span>
          {last && <span className="task-step-goal muted small">完了条件</span>}
        </button>
      )}
      {step.checked_at && (
        <span className="task-step-by muted small" data-tip={`${ACTOR_LABELS[step.checked_by ?? "user"]}が ${formatFullDateTime(step.checked_at)} にチェック`}>
          {ACTOR_LABELS[step.checked_by ?? "user"]}・{formatDayTime(step.checked_at)}
        </span>
      )}
      <IconButton icon={Trash2} size="xs" iconSize={12} label="ステップを消す" onClick={() => s.remove(step)} />
    </li>
  );
}

/** 「ステップ」の欄（進み・行・下に足す欄。最後の行が完了条件） */
export function TaskSteps({ projectId, detail }: { projectId: number; detail: TaskDetail }) {
  const s = useTaskSteps(projectId, detail);
  const fold = useFold("tasks", "detail:steps");
  const progress = stepProgress(detail.task.steps_checked, detail.task.steps_total);
  return (
    <FoldSection look={FOLD_ROW} icon={ListChecks} label={progress ? `ステップ ${progress}` : "ステップ"} open={fold.open} onToggle={fold.toggle}>
      {s.steps.length === 0 && <p className="task-detail-note muted small">やる順に区切りを書きます。最後の行が完了条件です。ステップが 1 つ以上あるとタスク化（実行待ち）にできます。</p>}
      {s.steps.length > 0 && (
        <ol className="task-steps">
          {s.steps.map((step, i) => (
            <StepRow key={step.id} s={s} step={step} last={i === s.steps.length - 1} />
          ))}
        </ol>
      )}
      <input
        type="text"
        className="task-step-add"
        value={s.draft}
        maxLength={TASK_TEXT_MAX}
        placeholder="＋ ステップを足す（Enter）"
        aria-label="ステップを足す"
        onChange={(e) => s.setDraft(e.target.value)}
        onKeyDown={(e) => {
          // 日本語入力の変換を決める Enter では足さない（matchKeyOf が合わせない）
          if (!matchKeyOf(e, fieldKeys.commit)) return;
          e.preventDefault();
          s.add();
        }}
      />
    </FoldSection>
  );
}
