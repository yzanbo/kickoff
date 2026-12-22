import "./ClosingNotice.css";
import { X } from "lucide-react";
import type { TaskSummary } from "@shared/tasks/types";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { Notice } from "@/foundation/ui/kit/Notice";
import { cx } from "@/foundation/ui/lib/cx";
import { LockChatButton } from "@/features/tasks/ui/parts/LockChatButton";
import { dismissClosingNotice, moveTaskState } from "@/features/tasks/ui/taskActions";
import { ClosingFields, ClosingResultNote } from "./ClosingFields";
import { closingNoticeViewOf, type ClosingNoticeView } from "./closingNoticeModel";
import { useClosing } from "./useClosing";

/**
 * 1 件の画面の片付けの知らせ。出ていないあいだは中身を置かない（ワークツリーを調べに行かず、もう一度出たときは何も選んでいない形から始める。
 * 状態が変わったときも同じ）
 */
export function ClosingNotice({ projectId, task }: { projectId: number; task: TaskSummary }) {
  const view = closingNoticeViewOf(task);
  return view === null ? null : <ClosingNoticeBody key={task.state} projectId={projectId} task={task} view={view} />;
}

/**
 * 知らせの中身: 残っているものの選びと、［完了にする］か［片付ける］・［〇〇にしない（〇〇に戻す）］・×（完了確認にはない）。片付けている途中（ほかのウィンドウやスマホで
 * 始めたものも）と、押した操作が終わるまでは、どのボタンも止める（片付けと戻すを重ねないため）
 */
function ClosingNoticeBody({ projectId, task, view }: { projectId: number; task: TaskSummary; view: ClosingNoticeView }) {
  const closing = useClosing(projectId, task.number, view.to);
  const { undo } = view;
  const stopped = closing.busy || view.running;
  const blocked = view.blocked ?? closing.blocked;
  return (
    <Notice look="boxed" className={cx("task-notice task-closing-notice", view.tone === "review" ? "task-notice-review" : "task-notice-done")} role="status">
      <div className="task-closing-head">
        <span>{view.title}</span>
        {view.dismissable && (
          <IconButton icon={X} size="xs" iconSize={12} label="片付けの知らせを閉じる" disabled={stopped} onClick={() => void closing.run(() => dismissClosingNotice(projectId, task.number))} />
        )}
      </div>
      {view.last !== null && <ClosingResultNote result={view.last} />}
      <ClosingFields closing={closing} disabled={stopped} />
      {view.running ? <span className="muted small">片付けています…</span> : blocked !== null && closing.plan !== undefined && <span className="muted small">{blocked}</span>}
      <div className="task-closing-actions">
        <button type="button" className="btn btn-primary" data-size="sm" disabled={stopped || blocked !== null} onClick={() => void closing.run(() => closing.submit())}>
          {view.submitLabel}
        </button>
        {undo !== null && (
          <button
            type="button"
            className="btn"
            data-size="sm"
            disabled={stopped || undo.blocked !== null}
            data-tip={undo.blocked ?? undefined}
            onClick={() => void closing.run(() => moveTaskState(projectId, task, { kind: "move", to: undo.back, label: undo.label, disabled: null }, "undo"))}
          >
            {undo.label}
          </button>
        )}
        {[...view.workingChats, ...(undo?.openChat ? [undo.openChat] : [])].map((open) => (
          <LockChatButton key={open.chatId} projectId={projectId} task={task} open={open} />
        ))}
      </div>
      {undo !== null && undo.notes.length > 0 && <span className="muted small">{undo.notes.join("。")}。</span>}
    </Notice>
  );
}
