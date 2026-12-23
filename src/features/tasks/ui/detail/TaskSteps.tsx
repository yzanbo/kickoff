import "./TaskSteps.css";
import { ChevronDown, ChevronRight, GripVertical, Trash2 } from "lucide-react";
import { ACTOR_LABELS, TASK_TEXT_MAX, type TaskDetail, type TaskStep } from "@shared/tasks/types";
import { matchKeyOf } from "@/foundation/ui/commands";
import { useFold } from "@/foundation/ui/hooks/useFold";
import { FOLD_ROW, FoldSection } from "@/foundation/ui/kit/FoldHead";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { fieldKeys } from "@/foundation/ui/kit/keys";
import { formatDayTime, formatFullDateTime } from "@/foundation/ui/lib/time";
import { AddDraftSaveNotice } from "./AddDraftSaveNotice";
import { DoneFold } from "./sections/DoneFold";
import { DraftHoldArea, useHeldFold } from "./sections/draftHold";
import { StepTextEditor } from "./StepTextEditor";
import { doneFoldKey, stepListFoldKey, stepRowFoldKey } from "./taskFoldKeys";
import { stepDisplayOf, type StepListView } from "./taskStepsModel";
import { useTaskSteps, type TaskStepsState } from "./useTaskSteps";

/**
 * チェックした行は「済んだステップ」へ移って描き直され、ピントが外れるので、隣の行のチェック（なければリストの見出し）へ移す（キーボードで続けて操作できるように）。
 * 移す先は、動く前の並びから決める
 */
function focusNeighborAfter(check: HTMLElement, moved: Promise<unknown>): void {
  const row = check.closest("li");
  const list = check.closest<HTMLElement>(".task-step-list");
  // 続けて操作すると隣の行も描き直されるので、要素ではなく ID で覚え、移すときに探す
  const id = ((row?.nextElementSibling ?? row?.previousElementSibling) as HTMLElement | null | undefined)?.dataset.stepId;
  void moved.then(() =>
    requestAnimationFrame(() => {
      if (document.activeElement !== document.body) return;
      const next = id === undefined ? null : list?.querySelector<HTMLElement>(`[data-step-id="${id}"] .task-step-check`);
      (next ?? list?.querySelector<HTMLElement>("button"))?.focus();
    }),
  );
}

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
    <li className="task-step-item" data-step-id={step.id} data-checked={checked || undefined} {...(editing ? {} : s.drag.itemProps(step.id))}>
      <div className="task-step" data-editing={editing || undefined}>
        <GripVertical className="task-step-grip muted" size={12} aria-hidden />
        <input
          type="checkbox"
          className="task-step-check"
          checked={checked}
          aria-label={checked ? `「${display.title}」のチェックを外す` : `「${display.title}」をチェックする`}
          onChange={(e) => focusNeighborAfter(e.currentTarget, s.toggle(step, e.target.checked))}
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
          <StepTextEditor className="task-step-field" initial={step.text} maxLength={TASK_TEXT_MAX} onSubmit={(text) => s.saveText(step, text)} onCancel={() => s.edit(null)} />
        ) : (
          <button type="button" className="task-step-text" data-tip="押して直す" onClick={() => s.edit(step)}>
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

/** 1 つのリスト: 済んだステップ（1 行に畳む）→ 残り → 足す欄（独立して開閉を保存する。いまのリストは色で示し、前のリストも開けば同じように直せる） */
export function StepList({ projectId, detail, view }: { projectId: number; detail: TaskDetail; view: StepListView }) {
  const { number } = detail.task;
  const fold = useHeldFold(useFold("tasks", stepListFoldKey(projectId, number, view.key), { defaultOpen: view.defaultOpen }));
  const s = useTaskSteps(projectId, detail, view);
  const label = (
    <span className="task-step-list-name" data-current={view.current || undefined}>
      {view.head}
    </span>
  );
  const rows = (steps: readonly TaskStep[]) => (
    <ol className="task-steps">
      {steps.map((step) => (
        <StepRow key={step.id} projectId={projectId} number={number} s={s} step={step} />
      ))}
    </ol>
  );
  return (
    <FoldSection look={FOLD_ROW} wrapClassName="task-step-list" label={label} open={fold.open} onToggle={fold.toggle}>
      <DraftHoldArea hold={fold.hold}>
        {view.steps.length === 0 && <p className="task-detail-note muted small">{view.texts.empty}</p>}
        {s.done.length > 0 && (
          <DoneFold label="済んだステップ" note={String(s.done.length)} foldKey={doneFoldKey(projectId, number, "steps", view.key)}>
            {rows(s.done)}
          </DoneFold>
        )}
        {s.left.length > 0 && rows(s.left)}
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
      </DraftHoldArea>
    </FoldSection>
  );
}
