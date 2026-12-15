import "./TaskSteps.css";
import { useState } from "react";
import { GripVertical, ListChecks, Square, SquareCheck, Trash2 } from "lucide-react";
import { stepProgress } from "@shared/tasks/flow";
import { isGoalStep, type StepKind } from "@shared/tasks/steps";
import { ACTOR_LABELS, TASK_TEXT_MAX, type TaskDetail, type TaskStep } from "@shared/tasks/types";
import { matchKeyOf } from "@/foundation/ui/commands";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { FOLD_ROW, FoldHead, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { InlineName } from "@/foundation/ui/kit/InlineName";
import { fieldKeys } from "@/foundation/ui/kit/keys";
import { formatDayTime, formatFullDateTime } from "@/foundation/ui/lib/time";
import { StepProgressBar } from "@/features/tasks/ui/parts/StepProgressBar";
import type { StepDraftsController } from "./stepDrafts";
import { listHeadOf, stepsViewOf } from "./taskStepsModel";
import { useTaskSteps, type TaskStepsState } from "./useTaskSteps";

/** 誰がいつチェックしたか */
function CheckedBy({ step }: { step: TaskStep }) {
  if (!step.checked_at) return null;
  const by = ACTOR_LABELS[step.checked_by ?? "user"];
  return (
    <span className="task-step-by muted small" data-tip={`${by}が ${formatFullDateTime(step.checked_at)} にチェック`}>
      {by}・{formatDayTime(step.checked_at)}
    </span>
  );
}

/** ステップ 1 行（つまみ・チェック・文（押すとその場で直す）・実行のリストの最後の行は完了条件・誰がいつチェックしたか・消す） */
function StepRow({ s, step, goal }: { s: TaskStepsState; step: TaskStep; goal: boolean }) {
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
          {goal && <span className="task-step-goal muted small">完了条件</span>}
        </button>
      )}
      <CheckedBy step={step} />
      <IconButton icon={Trash2} size="xs" iconSize={12} label="ステップを消す" onClick={() => s.remove(step)} />
    </li>
  );
}

/** リストごとの空のときの説明と、足す欄の文 */
const LIST_TEXTS: Record<StepKind, { empty: string; add: string }> = {
  run: { empty: "やる順に区切りを書きます。最後の行が完了条件です。実行のステップが 1 つ以上あると実行待ちにできます。", add: "＋ ステップを足す（Enter）" },
  review: { empty: "レビュー中に AI が、このタスクで見る観点を書きます。", add: "＋ レビューの観点を足す（Enter）" },
};

/** いまの回の 1 つのリスト（見出し・行・下に足す欄） */
function StepList({
  projectId,
  detail,
  kind,
  steps,
  stepDrafts,
}: {
  projectId: number;
  detail: TaskDetail;
  kind: StepKind;
  steps: readonly TaskStep[];
  stepDrafts: StepDraftsController;
}) {
  const s = useTaskSteps(projectId, detail, kind, steps, stepDrafts);
  const texts = LIST_TEXTS[kind];
  return (
    <div className="task-step-list">
      <div className="task-step-list-head muted small">{listHeadOf(kind, steps)}</div>
      {steps.length === 0 && <p className="task-detail-note muted small">{texts.empty}</p>}
      {steps.length > 0 && (
        <ol className="task-steps">
          {steps.map((step, i) => (
            <StepRow key={step.id} s={s} step={step} goal={isGoalStep(kind, i, steps.length)} />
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
        placeholder={texts.add}
        aria-label={kind === "run" ? "ステップを足す" : "レビューの観点を足す"}
        onChange={(e) => s.setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (s.saving) return;
          // 日本語入力の変換を決める Enter では足さない（matchKeyOf が合わせない）
          if (!matchKeyOf(e, fieldKeys.commit)) return;
          e.preventDefault();
          s.add();
        }}
      />
    </div>
  );
}

/** 前の回の、見るだけのリスト（変えられないので、チェックの印と誰がいつだけ） */
function PastList({ kind, steps }: { kind: StepKind; steps: readonly TaskStep[] }) {
  if (steps.length === 0) return null;
  return (
    <div className="task-step-list">
      <div className="task-step-list-head muted small">{listHeadOf(kind, steps)}</div>
      <ol className="task-steps">
        {steps.map((step, i) => (
          <li key={step.id} className="task-step" data-checked={step.checked_at !== null || undefined}>
            {step.checked_at ? <SquareCheck size={13} aria-label="チェック済み" /> : <Square size={13} className="muted" aria-label="チェックなし" />}
            <span className="task-step-text">
              <span className="task-step-label">{step.text}</span>
              {isGoalStep(kind, i, steps.length) && <span className="task-step-goal muted small">完了条件</span>}
            </span>
            <CheckedBy step={step} />
          </li>
        ))}
      </ol>
    </div>
  );
}

/** たたんだ前の回（開けば見るだけのリスト） */
function PastRound({ label, run, review }: { label: string; run: readonly TaskStep[]; review: readonly TaskStep[] }) {
  const [open, setOpen] = useState(false);
  return (
    <FoldSection look={FOLD_ROW} label={label} open={open} onToggle={() => setOpen((o) => !o)}>
      <PastList kind="run" steps={run} />
      <PastList kind="review" steps={review} />
    </FoldSection>
  );
}

/**
 * 「ステップ」の欄（進み・いまの回の実行とレビューの 2 つのリスト・たたんだ前の回。回が 1 つなら回の見出しは出さない）。
 * 実行中・レビュー中は見出しのすぐ下に欄の幅いっぱいの進みのバー（字下げした中身より上に置くので、FoldSection を開いて組む。畳んでも出す）
 */
export function TaskSteps({ projectId, detail, stepDrafts }: { projectId: number; detail: TaskDetail; stepDrafts: StepDraftsController }) {
  const fold = useFold("tasks", "detail:steps");
  const view = stepsViewOf(detail);
  const progress = stepProgress(detail.task.steps_checked, detail.task.steps_total);
  return (
    <div className={FOLD_ROW.wrap}>
      <FoldHead look={FOLD_ROW} icon={ListChecks} label={progress ? `ステップ ${progress}` : "ステップ"} open={fold.open} onToggle={fold.toggle} />
      <StepProgressBar task={detail.task} className="task-steps-bar" />
      <Collapse open={fold.open} indent>
        {view.roundHead && <div className="task-step-round">{view.roundHead}</div>}
        <StepList projectId={projectId} detail={detail} kind="run" steps={view.current.run} stepDrafts={stepDrafts} />
        <StepList projectId={projectId} detail={detail} kind="review" steps={view.current.review} stepDrafts={stepDrafts} />
        {view.past.map((p) => (
          <PastRound key={p.round} label={p.label} run={p.steps.run} review={p.steps.review} />
        ))}
      </Collapse>
    </div>
  );
}
