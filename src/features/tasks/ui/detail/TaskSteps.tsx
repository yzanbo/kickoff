import "./TaskSteps.css";
import { ChevronDown, ChevronRight, GripVertical, ListChecks, Trash2 } from "lucide-react";
import { ACTOR_LABELS, TASK_TEXT_MAX, type TaskDetail, type TaskStep } from "@shared/tasks/types";
import { matchKeyOf } from "@/foundation/ui/commands";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { Collapse } from "@/foundation/ui/kit/Collapse";
import { FOLD_ROW, FoldHead, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { fieldKeys } from "@/foundation/ui/kit/keys";
import { formatDayTime, formatFullDateTime } from "@/foundation/ui/lib/time";
import { StepProgressBar } from "@/features/tasks/ui/parts/StepProgressBar";
import { AddDraftSaveNotice } from "./AddDraftSaveNotice";
import { useMoveCurrentDraft } from "./addDrafts";
import { StepTextEditor } from "./StepTextEditor";
import { stepListFoldKey, stepRowFoldKey, taskSectionFoldKey } from "./taskFoldKeys";
import { stepDisplayOf, stepsViewOf, unlistedStepsView, type StepListView } from "./taskStepsModel";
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

/**
 * ステップ 1 行（開閉ボタンはチェック・編集と別操作。閉じていてもタイトルとチェック状態が見える）。完了条件の行には「完了条件」を添え、
 * ほかの行はマウスを載せると［完了条件にする］が出る
 */
function StepRow({ projectId, number, s, step }: { projectId: number; number: number; s: TaskStepsState; step: TaskStep }) {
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
            {step.is_goal && <span className="task-step-goal muted small">完了条件</span>}
          </button>
        )}
        {step.checked_at && !fold.open && (
          <span className="task-step-by muted small" data-tip={`${ACTOR_LABELS[step.checked_by ?? "user"]}が ${formatFullDateTime(step.checked_at)} にチェック`}>
            {ACTOR_LABELS[step.checked_by ?? "user"]}・{formatDayTime(step.checked_at)}
          </span>
        )}
        {!step.is_goal && !editing && (
          <button type="button" className="task-step-goal-set small" aria-label={`「${display.title}」を完了条件にする`} onClick={() => s.setGoal(step)}>
            完了条件にする
          </button>
        )}
        <IconButton icon={Trash2} size="xs" iconSize={12} label="ステップを消す" onClick={() => s.remove(step)} />
      </div>
      {display.hasDetails && fold.open && <StepDetails step={step} body={display.body} />}
    </li>
  );
}

/** 1 つのリスト（独立して開閉を保存する。いまのリストは初めは開いて色で示し、前のリストも開けば同じように直せる） */
function StepList({ projectId, detail, view }: { projectId: number; detail: TaskDetail; view: StepListView }) {
  const { number } = detail.task;
  const fold = useFold("tasks", stepListFoldKey(projectId, number, view.key), { defaultOpen: view.defaultOpen });
  const s = useTaskSteps(projectId, detail, view);
  const label = (
    <span className="task-step-list-name" data-current={view.current || undefined}>
      {view.head}
    </span>
  );
  return (
    <FoldSection look={FOLD_ROW} wrapClassName="task-step-list" label={label} open={fold.open} onToggle={fold.toggle}>
      {view.steps.length === 0 && <p className="task-detail-note muted small">{view.texts.empty}</p>}
      {view.steps.length > 0 && (
        <ol className="task-steps">
          {view.steps.map((step) => (
            <StepRow key={step.id} projectId={projectId} number={number} s={s} step={step} />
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
        placeholder={view.texts.add}
        aria-label={view.texts.addLabel}
        onChange={(e) => s.setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (s.saving) return;
          if (!matchKeyOf(e, fieldKeys.commit)) return;
          e.preventDefault();
          s.add();
        }}
      />
      {s.saveFailed && <AddDraftSaveNotice />}
    </FoldSection>
  );
}

/**
 * 「ステップ」の欄: リスト（実装 N・修正 N）を作った順に並べ、欄・リスト・各行の開閉を独立して保存する。見出しはいまのリストの名前と進み。
 * 実装中は見出しの下に進みのバーを出す（レビューの観点の進みと、修正中の直す指摘の進みはレビュー指摘欄に出す）
 */
export function TaskSteps({ projectId, detail }: { projectId: number; detail: TaskDetail }) {
  const { number, state } = detail.task;
  const fold = useFold("tasks", taskSectionFoldKey(projectId, number, "steps"), { defaultOpen: true });
  const view = stepsViewOf(detail);
  const target = view.lists.find((list) => list.current)?.target;
  const hasUnlistedDraft = useMoveCurrentDraft(projectId, number, target === "current" ? null : (target ?? null));
  const lists = hasUnlistedDraft ? [...view.lists, unlistedStepsView("リストを作る前の書きかけ")] : view.lists;
  const showStepBar = state === "implementing";
  return (
    <div className={FOLD_ROW.wrap}>
      <FoldHead look={FOLD_ROW} icon={ListChecks} label={view.head} open={fold.open} onToggle={fold.toggle} />
      {showStepBar && (
        <StepProgressBar
          task={{ state, steps_checked: view.progress.checked, steps_total: view.progress.total, steps_list: detail.task.steps_list }}
          className="task-steps-bar"
        />
      )}
      <Collapse open={fold.open} indent>
        {lists.map((list) => (
          <StepList key={list.key} projectId={projectId} detail={detail} view={list} />
        ))}
      </Collapse>
    </div>
  );
}
