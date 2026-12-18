import "./TaskStartButton.css";
import type { TaskDetail } from "@shared/tasks/types";
import { Popover, usePopover } from "@/foundation/ui/kit/Popover";
import { TaskStartForm } from "./TaskStartForm";
import { useTaskStart } from "./useTaskStart";

/**
 * 1 件の画面のボタン（状態で名前が変わる: 仕様作成「調べる」・実装待ち「実行する」・実装中「続ける」・実装後レビュー待ちと実装後レビュー修正済み「レビューを頼む」・
 * 実装後レビュー中と実装後レビュー修正中「続ける」。ほかの状態には出さない）。
 * 押すと確かめのポップオーバー（［どのチャットで］の枠（チャット・AI・頼む文）と［作業場所］の枠）。始めている間（作業場所を移す確かめのダイアログも）は外を押しても閉じない
 */
export function TaskStartButton({ projectId, detail }: { projectId: number; detail: TaskDetail }) {
  // 中の ref は分けて受ける（オブジェクトのまま pop.anchor を ref に渡すと React Compiler が外す）
  const { anchor, ...pop } = usePopover();
  const s = useTaskStart(projectId, detail);
  if (s.kind === null) return null;
  const close = () => {
    pop.close();
    s.closed();
  };
  return (
    <div className="task-start">
      <button ref={anchor} type="button" className="btn btn-primary" data-size="sm" aria-haspopup="dialog" aria-expanded={pop.open} onClick={pop.toggle}>
        {s.label}
      </button>
      {pop.open && (
        <Popover anchor={anchor} align="end" label={s.title} title={s.title} className="task-start-pop" dismissable={!s.starting} onClose={close}>
          <TaskStartForm s={s} onStarted={close} />
        </Popover>
      )}
    </div>
  );
}
