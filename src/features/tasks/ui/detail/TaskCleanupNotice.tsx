import "./TaskNotices.css";
import { useState } from "react";
import { X } from "lucide-react";
import type { TaskDetail } from "@shared/tasks/types";
import { CheckField } from "@/foundation/ui/kit/Field";
import { IconButton } from "@/foundation/ui/kit/IconButton";
import { Notice } from "@/foundation/ui/kit/Notice";
import { worktreeLabel } from "@/foundation/ui/workplace/WorktreePicker";
import { useWorktrees } from "@/foundation/ui/workplace/worktreesStore";
import { cleanupTask, dismissCleanupNotice, moveTaskState } from "@/features/tasks/ui/taskActions";
import { closingChoicesOf } from "@/features/tasks/ui/taskStateModel";
import { LockChatButton } from "./LockChatButton";
import { cleanupChecksOf, cleanupPicksOf, cleanupViewOf, type CleanupView } from "./taskCleanupModel";

/**
 * 片付けの知らせ（AI が完了・取消にしたとき。押すか閉じるまで残る）。出ていないあいだは中身を置かない（ワークツリーの一覧を取りに行かず、
 * もう一度出たときはチェックを外した形から始める）
 */
export function TaskCleanupNotice({ projectId, detail }: { projectId: number; detail: TaskDetail }) {
  const view = cleanupViewOf(detail.task);
  return view === null ? null : <CleanupNoticeBody projectId={projectId} detail={detail} view={view} />;
}

/**
 * 知らせの中身: つないだチャットのアーカイブとワークツリーを消すのを選んで［片付ける］か、［完了にしない（〇〇に戻す）］で完了・取消にする前の
 * 状態へ戻すか（元に戻すボタンと同じ移しで、どちらか一方）、× で閉じる。押した操作が終わるまでほかのボタンを止める（片付けと戻すを重ねないため）
 */
function CleanupNoticeBody({ projectId, detail, view }: { projectId: number; detail: TaskDetail; view: CleanupView }) {
  const worktrees = useWorktrees(projectId);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const { task } = detail;
  const choices = closingChoicesOf(detail.chats, worktrees);
  // 操作は失敗をお知らせで出して終わるので、ここでは終わったら止めを外すだけ
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    void work().finally(() => setBusy(false));
  };
  const toggle = (key: string, on: boolean) =>
    setPicked((was) => {
      const next = new Set(was);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const undo = { kind: "move" as const, to: view.back, label: view.undoLabel, disabled: null };
  return (
    <Notice look="boxed" className="task-notice task-notice-done task-cleanup" role="status">
      <div className="task-cleanup-head">
        <span>{view.title}</span>
        <IconButton icon={X} size="xs" iconSize={12} label="片付けの知らせを閉じる" disabled={busy} onClick={() => run(() => dismissCleanupNotice(projectId, task.number))} />
      </div>
      {cleanupChecksOf(choices, worktreeLabel).map((c) => (
        <CheckField key={c.key} label={c.label} help={c.help} checked={picked.has(c.key)} disabled={busy} onChange={(on) => toggle(c.key, on)} />
      ))}
      {view.cleanupBlocked && <span className="muted small">{view.cleanupBlocked}</span>}
      <div className="task-cleanup-actions">
        <button
          type="button"
          className="btn btn-primary"
          data-size="sm"
          disabled={busy || view.cleanupBlocked !== null}
          onClick={() => run(() => cleanupTask(projectId, task.number, cleanupPicksOf(choices, picked)))}
        >
          片付ける
        </button>
        <button
          type="button"
          className="btn"
          data-size="sm"
          disabled={busy || view.undoBlocked !== null}
          data-tip={view.undoBlocked ?? undefined}
          onClick={() => run(() => moveTaskState(projectId, task, undo, "undo"))}
        >
          {view.undoLabel}
        </button>
        {view.undoLockChat && <LockChatButton projectId={projectId} task={detail.task} open={view.undoLockChat} />}
      </div>
    </Notice>
  );
}
