import { useRef, useState } from "react";
import { taskTitle } from "@shared/chat/chatTask";
import { PROPOSAL_KIND_LABELS, TASK_TEXT_MAX, type TaskDetail, type TaskSummary } from "@shared/tasks/types";
import { matchKeyOf } from "@/foundation/ui/commands";
import { alert } from "@/foundation/ui/kit/ask";
import { Dialog } from "@/foundation/ui/kit/Dialog";
import { DialogActions } from "@/foundation/ui/kit/DialogActions";
import { dialogKeys } from "@/foundation/ui/kit/keys";
import { askDialog } from "@/foundation/ui/kit/openDialog";
import { ClosingFields } from "./ClosingFields";
import { closingResultLines, keptChatsLines } from "./closingModel";
import { useClosing } from "./useClosing";

/** 取消の理由（省ける）と片付けを聞いて、取消にする。やめた・断られたら null */
export const askCancelTask = (projectId: number, task: TaskSummary): Promise<TaskDetail | null> =>
  askDialog<TaskDetail | null>((done) => <CancelTaskDialog projectId={projectId} task={task} done={done} />);

/**
 * 取消のダイアログ。コアは取消へ移してから片付けるので、失うものが増えていたら取消にせずに、開いたまま選び直してもらう。
 * 取消にしたあとの片付けの失敗と、作業中なので残したチャットは、もう選び直す場所がないので、閉じてからお知らせで出す
 */
function CancelTaskDialog({ projectId, task, done }: { projectId: number; task: TaskSummary; done: (detail: TaskDetail | null) => void }) {
  const [reason, setReason] = useState(task.cancel_reason ?? "");
  const closing = useClosing(projectId, task.number, "cancelled");
  const ref = useRef<HTMLDialogElement>(null);
  const submit = () => {
    if (closing.busy || closing.blocked !== null) return;
    void closing.run(async () => {
      const outcome = await closing.submit(reason.trim());
      if (outcome === null || outcome.kind === "changed") return;
      done(outcome.task);
      if (outcome.kind === "partial") {
        const { failed, kept, done: finished } = closingResultLines(outcome.result);
        await alert("取消にしましたが、片付けられなかったものがあります", [...failed, ...kept, ...finished].join("\n"));
      } else if (outcome.kept_chats.length > 0) await alert("取消にしました", keptChatsLines(outcome.kept_chats).join("\n"));
    });
  };
  return (
    <Dialog
      title={`「${taskTitle(task)}」を取消にしますか？`}
      size={480}
      dialogRef={ref}
      // 理由を書いたら、外側を押した・画面を替えただけでは閉じない
      closeOnBackdrop={!closing.busy && reason === (task.cancel_reason ?? "")}
      onClose={() => done(null)}
      onSubmit={submit}
      actions={
        <>
          {closing.plan !== undefined && closing.blocked !== null && <span className="warn-text small">{closing.blocked}</span>}
          <DialogActions onCancel={() => ref.current?.close()} submit={{ label: PROPOSAL_KIND_LABELS.cancel, busyLabel: "片付けています…", busy: closing.busy, disabled: closing.blocked !== null }} />
        </>
      }
    >
      <label className="field">
        <span className="field-label">取消の理由（省けます）</span>
        <textarea
          className="task-cancel-dialog-text"
          value={reason}
          rows={3}
          maxLength={TASK_TEXT_MAX}
          autoFocus
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => {
            // 決めるキー（Enter）で決める（Shift+Enter は改行。変換を確定する Enter は matchKeyOf が合わせない）
            if (!matchKeyOf(e, dialogKeys.confirm)) return;
            e.preventDefault();
            submit();
          }}
        />
      </label>
      <ClosingFields closing={closing} disabled={closing.busy} />
    </Dialog>
  );
}
