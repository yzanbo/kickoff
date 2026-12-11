import "./TaskStartButton.css";
import { TASK_PROMPT_KIND_LABELS } from "@shared/tasks/prompts";
import type { TaskDetail } from "@shared/tasks/types";
import { Popover, usePopover } from "@/foundation/ui/kit/Popover";
import { TaskStartForm } from "./TaskStartForm";
import { useTaskStart } from "./useTaskStart";

/**
 * 1 件の画面のボタン（状態で名前が変わる: 検討中「調べる」・実行待ち「実行する」・実行中「続ける」。完了・取消は出さない）。
 * 押すと確かめのポップオーバー（どのチャットで・作業場所・頼む文）。始めている間（作業場所を移す確かめのダイアログも）は外を押しても閉じない
 */
export function TaskStartButton({ projectId, detail }: { projectId: number; detail: TaskDetail }) {
  // 中の ref は分けて受ける（オブジェクトのまま pop.anchor を ref に渡すと React Compiler が外す）
  const { anchor, ...pop } = usePopover();
  const s = useTaskStart(projectId, detail);
  if (s.kind === null) return null;
  const label = TASK_PROMPT_KIND_LABELS[s.kind];
  const close = () => {
    pop.close();
    s.closed();
  };
  return (
    <div className="task-start">
      <button ref={anchor} type="button" className="btn btn-primary" data-size="sm" aria-haspopup="dialog" aria-expanded={pop.open} onClick={pop.toggle}>
        {label}
      </button>
      {pop.open && (
        <Popover anchor={anchor} align="end" label={`タスクを${label}`} title={`タスクを${label}`} className="task-start-pop" dismissable={!s.starting} onClose={close}>
          <TaskStartForm s={s} onStarted={close} />
        </Popover>
      )}
    </div>
  );
}
