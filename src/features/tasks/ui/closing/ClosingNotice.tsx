import "./ClosingNotice.css";
import { X } from "lucide-react";
import type { TaskSummary } from "@shared/tasks/types";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { Notice } from "@/foundation/ui/kit/Notice";
import { LockChatButton } from "@/features/tasks/ui/parts/LockChatButton";
import { dismissClosingNotice, moveTaskState } from "@/features/tasks/ui/taskActions";
import { ClosingFields, ClosingResultNote } from "./ClosingFields";
import { closingNoticeViewOf, type ClosingNoticeView } from "./closingNoticeModel";
import { useClosing } from "./useClosing";

/**
 * AI が完了・取消にしたあとの片付けの知らせ（完了確認の片付けは「次にやること」の枠の中。ClosingPanel）。出ていないあいだは中身を置かない
 * （ワークツリーを調べに行かず、もう一度出たときは何も選んでいない形から始める。状態が変わったときも同じ）
 */
export function ClosingNotice({ projectId, task }: { projectId: number; task: TaskSummary }) {
  const view = task.state === "done_checking" ? null : closingNoticeViewOf(task);
  if (view === null) return null;
  return (
    <Notice look="boxed" className="task-notice task-closing-notice task-notice-done" role="status">
      <ClosingBody key={task.state} projectId={projectId} task={task} view={view} framed={false} />
    </Notice>
  );
}

/** 完了確認の片付けの選びと［完了にする］（「次にやること」の枠の中。何をするかは枠の見出しが出す） */
export function ClosingPanel({ projectId, task }: { projectId: number; task: TaskSummary }) {
  const view = closingNoticeViewOf(task);
  if (view === null) return null;
  return (
    <div className="task-closing-panel">
      <ClosingBody projectId={projectId} task={task} view={view} framed />
    </div>
  );
}

/**
 * 片付けの中身: 残っているものの選びと、［完了にする］か［片付ける］・［〇〇にしない（〇〇に戻す）］・×（完了確認にはない）。片付けている途中（ほかのウィンドウやスマホで
 * 始めたものも）と、押した操作が終わるまでは、どのボタンも止める（片付けと戻すを重ねないため）。framed = 枠の中（題は出さず、塗りつぶしのボタンを右端に置く）
 */
function ClosingBody({ projectId, task, view, framed }: { projectId: number; task: TaskSummary; view: ClosingNoticeView; framed: boolean }) {
  const closing = useClosing(projectId, task.number, view.to);
  const { undo } = view;
  const stopped = closing.busy || view.running;
  const blocked = view.blocked ?? closing.blocked;
  const submit = (
    <button key="submit" type="button" className="btn btn-primary" data-size="sm" disabled={stopped || blocked !== null} onClick={() => void closing.run(() => closing.submit())}>
      {view.submitLabel}
    </button>
  );
  const undoButton = undo !== null && (
    <button
      key="undo"
      type="button"
      className="btn"
      data-size="sm"
      disabled={stopped || undo.blocked !== null}
      data-tip={undo.blocked ?? undefined}
      onClick={() => void closing.run(() => moveTaskState(projectId, task, { kind: "move", to: undo.back, label: undo.label, disabled: null }, "undo"))}
    >
      {undo.label}
    </button>
  );
  const chats = [...view.workingChats, ...(undo?.openChat ? [undo.openChat] : [])].map((open) => <LockChatButton key={open.chatId} projectId={projectId} task={task} open={open} />);
  return (
    <>
      {!framed && (
        <div className="task-closing-head">
          <span>{view.title}</span>
          {view.dismissable && (
            <IconButton icon={X} size="xs" iconSize={12} label="片付けの知らせを閉じる" disabled={stopped} onClick={() => void closing.run(() => dismissClosingNotice(projectId, task.number))} />
          )}
        </div>
      )}
      {view.last !== null && <ClosingResultNote result={view.last} />}
      <ClosingFields closing={closing} disabled={stopped} />
      {view.running ? <span className="muted small">片付けています…</span> : blocked !== null && closing.plan !== undefined && <span className="muted small">{blocked}</span>}
      <div className="task-closing-actions">{framed ? [...chats, undoButton, submit] : [submit, undoButton, ...chats]}</div>
      {undo !== null && undo.notes.length > 0 && <span className="muted small">{undo.notes.join("。")}。</span>}
    </>
  );
}
