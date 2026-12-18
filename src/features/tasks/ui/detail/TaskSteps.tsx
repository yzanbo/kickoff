import "./TaskSteps.css";
import { ChevronDown, ChevronRight, GripVertical, ListChecks, Square, SquareCheck, Trash2 } from "lucide-react";
import { stepProgress } from "@shared/tasks/flow";
import { countSteps, isGoalStep, progressKindOf, type StepKind } from "@shared/tasks/steps";
import { ACTOR_LABELS, TASK_TEXT_MAX, type TaskDetail, type TaskStep } from "@shared/tasks/types";
import { matchKeyOf } from "@/foundation/ui/commands";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { FOLD_ROW, FoldHead, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { fieldKeys } from "@/foundation/ui/kit/keys";
import { formatDayTime, formatFullDateTime } from "@/foundation/ui/lib/time";
import { StepProgressBar } from "@/features/tasks/ui/parts/StepProgressBar";
import type { StepDraftsController } from "./stepDrafts";
import { StepTextEditor } from "./StepTextEditor";
import { implRoundFoldKey, stepListFoldKey, stepRowFoldKey, taskSectionFoldKey } from "./taskFoldKeys";
import { listHeadOf, stepDisplayOf, stepsViewOf } from "./taskStepsModel";
import { useTaskSteps, type TaskStepsState } from "./useTaskSteps";

/** 行の詳細（複数行の 2 行目以降と、チェックした人・時刻） */
function StepDetails({ step, body }: { step: TaskStep; body: string | null }) {
  const by = step.checked_at ? ACTOR_LABELS[step.checked_by ?? "user"] : null;
  return (
    <div className="task-step-details small">
      {body && <p className="task-step-body">{body}</p>}
      {step.checked_at && by && (
        <span className="task-step-check-record muted" data-tip={`${by}が ${formatFullDateTime(step.checked_at)} にチェック`}>
          {by}が {formatFullDateTime(step.checked_at)} にチェック
        </span>
      )}
    </div>
  );
}

/** ステップ 1 行（開閉ボタンはチェック・編集と別操作。閉じていてもタイトルとチェック状態が見える） */
function StepRow({ projectId, number, s, step, goal }: { projectId: number; number: number; s: TaskStepsState; step: TaskStep; goal: boolean }) {
  const checked = step.checked_at !== null;
  const editing = s.editing === step.id;
  const display = stepDisplayOf(step);
  const fold = useFold("tasks", stepRowFoldKey(projectId, number, step.id), { defaultOpen: false });
  return (
    <li className="task-step-item" data-checked={checked || undefined} {...(editing ? {} : s.drag.itemProps(step.id))}>
      <div className="task-step" data-editing={editing || undefined}>
        <GripVertical className="task-step-grip muted" size={12} aria-hidden />
        <input
          type="checkbox"
          className="task-step-check"
          checked={checked}
          aria-label={checked ? `「${display.title}」のチェックを外す` : `「${display.title}」をチェックする`}
          onChange={(e) => s.toggle(step, e.target.checked)}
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
          <StepTextEditor className="task-step-field" initial={step.text} maxLength={TASK_TEXT_MAX} onSubmit={(text) => s.saveText(step, text)} onCancel={() => s.setEditing(null)} />
        ) : (
          <button type="button" className="task-step-text" data-tip="押して直す" onClick={() => s.setEditing(step.id)}>
            <span className="task-step-label">{display.title}</span>
            {goal && <span className="task-step-goal muted small">完了条件</span>}
          </button>
        )}
        {step.checked_at && !fold.open && (
          <span className="task-step-by muted small" data-tip={`${ACTOR_LABELS[step.checked_by ?? "user"]}が ${formatFullDateTime(step.checked_at)} にチェック`}>
            {ACTOR_LABELS[step.checked_by ?? "user"]}・{formatDayTime(step.checked_at)}
          </span>
        )}
        <IconButton icon={Trash2} size="xs" iconSize={12} label="ステップを消す" onClick={() => s.remove(step)} />
      </div>
      {display.hasDetails && fold.open && <StepDetails step={step} body={display.body} />}
    </li>
  );
}

/** リストごとの空のときの説明と、足す欄の文 */
const LIST_TEXTS: Record<StepKind, { empty: string; add: string }> = {
  run: { empty: "やる順に区切りを書きます。最後の行が完了条件です。実装ステップが 1 つ以上あると実装待ちにできます。", add: "＋ 実装ステップを足す（Enter）" },
  review: { empty: "実装後レビュー中に AI が、このタスクで見る観点を書きます。", add: "＋ レビューの観点を足す（Enter）" },
};

/** いまの回の 1 つのリスト（独立して開閉を保存する） */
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
  const { number, round } = detail.task;
  const fold = useFold("tasks", stepListFoldKey(projectId, number, round, kind), { defaultOpen: true });
  const s = useTaskSteps(projectId, detail, kind, steps, stepDrafts);
  const texts = LIST_TEXTS[kind];
  return (
    <FoldSection look={FOLD_ROW} wrapClassName="task-step-list" label={listHeadOf(kind, steps)} open={fold.open} onToggle={fold.toggle}>
      {steps.length === 0 && <p className="task-detail-note muted small">{texts.empty}</p>}
      {steps.length > 0 && (
        <ol className="task-steps">
          {steps.map((step, i) => (
            <StepRow key={step.id} projectId={projectId} number={number} s={s} step={step} goal={isGoalStep(kind, i, steps.length)} />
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
        aria-label={kind === "run" ? "実装ステップを足す" : "レビューの観点を足す"}
        onChange={(e) => s.setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (s.saving) return;
          if (!matchKeyOf(e, fieldKeys.commit)) return;
          e.preventDefault();
          s.add();
        }}
      />
    </FoldSection>
  );
}

/** 前の回の 1 行（見るだけ。詳細・チェック記録があれば開閉可能） */
function PastStepRow({ projectId, number, step, goal }: { projectId: number; number: number; step: TaskStep; goal: boolean }) {
  const display = stepDisplayOf(step);
  const fold = useFold("tasks", stepRowFoldKey(projectId, number, step.id), { defaultOpen: false });
  return (
    <li className="task-step-item" data-checked={step.checked_at !== null || undefined}>
      <div className="task-step">
        {step.checked_at ? <SquareCheck size={13} aria-label="チェック済み" /> : <Square size={13} className="muted" aria-label="チェックなし" />}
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
        <span className="task-step-text">
          <span className="task-step-label">{display.title}</span>
          {goal && <span className="task-step-goal muted small">完了条件</span>}
        </span>
        {step.checked_at && !fold.open && (
          <span className="task-step-by muted small">{ACTOR_LABELS[step.checked_by ?? "user"]}・{formatDayTime(step.checked_at)}</span>
        )}
      </div>
      {display.hasDetails && fold.open && <StepDetails step={step} body={display.body} />}
    </li>
  );
}

/** 前の回の、見るだけのリスト（独立して開閉を保存する） */
function PastList({ projectId, number, round, kind, steps }: { projectId: number; number: number; round: number; kind: StepKind; steps: readonly TaskStep[] }) {
  const fold = useFold("tasks", stepListFoldKey(projectId, number, round, kind), { defaultOpen: true });
  if (steps.length === 0) return null;
  return (
    <FoldSection look={FOLD_ROW} wrapClassName="task-step-list" label={listHeadOf(kind, steps)} open={fold.open} onToggle={fold.toggle}>
      <ol className="task-steps">
        {steps.map((step, i) => (
          <PastStepRow key={step.id} projectId={projectId} number={number} step={step} goal={isGoalStep(kind, i, steps.length)} />
        ))}
      </ol>
    </FoldSection>
  );
}

/** たたんだ前の実装の回（初めて開くときは閉じ、開閉を保存する） */
function PastRound({ projectId, number, round, label, run, review }: { projectId: number; number: number; round: number; label: string; run: readonly TaskStep[]; review: readonly TaskStep[] }) {
  const fold = useFold("tasks", implRoundFoldKey(projectId, number, round), { defaultOpen: false });
  return (
    <FoldSection look={FOLD_ROW} label={label} open={fold.open} onToggle={fold.toggle}>
      <PastList projectId={projectId} number={number} round={round} kind="run" steps={run} />
      <PastList projectId={projectId} number={number} round={round} kind="review" steps={review} />
    </FoldSection>
  );
}

/**
 * 「ステップ」の欄: 実装ステップとレビューの観点を回ごとに表示し、欄・回・リスト・各行の開閉を独立して保存する。
 * 実装中・実装後レビュー中は見出しの下に進みのバーを出す（実装後レビュー修正中の進みはレビュー指摘欄に出す）
 */
export function TaskSteps({ projectId, detail, stepDrafts }: { projectId: number; detail: TaskDetail; stepDrafts: StepDraftsController }) {
  const { number, state, round } = detail.task;
  const fold = useFold("tasks", taskSectionFoldKey(projectId, number, "steps"), { defaultOpen: true });
  const roundFold = useFold("tasks", implRoundFoldKey(projectId, number, round), { defaultOpen: true });
  const view = stepsViewOf(detail);
  const activeCounts = countSteps(progressKindOf(state) === "review" ? view.current.review : view.current.run);
  const progress = stepProgress(activeCounts.checked, activeCounts.total);
  const showStepBar = state === "implementing" || state === "impl_reviewing";
  const currentLists = (
    <>
      <StepList projectId={projectId} detail={detail} kind="run" steps={view.current.run} stepDrafts={stepDrafts} />
      <StepList projectId={projectId} detail={detail} kind="review" steps={view.current.review} stepDrafts={stepDrafts} />
    </>
  );
  return (
    <div className={FOLD_ROW.wrap}>
      <FoldHead look={FOLD_ROW} icon={ListChecks} label={progress ? `ステップ ${progress}` : "ステップ"} open={fold.open} onToggle={fold.toggle} />
      {showStepBar && <StepProgressBar task={{ state, steps_checked: activeCounts.checked, steps_total: activeCounts.total }} className="task-steps-bar" />}
      <Collapse open={fold.open} indent>
        {view.roundHead ? (
          <FoldSection look={FOLD_ROW} label={view.roundHead} open={roundFold.open} onToggle={roundFold.toggle}>
            {currentLists}
          </FoldSection>
        ) : (
          currentLists
        )}
        {view.past.map((p) => (
          <PastRound key={p.round} projectId={projectId} number={number} round={p.round} label={p.label} run={p.steps.run} review={p.steps.review} />
        ))}
      </Collapse>
    </div>
  );
}
