import { MessageSquare } from "lucide-react";
import type { TaskSummary } from "@shared/tasks/types";
import { openLockChat } from "@/features/tasks/ui/openLockChat";
import type { LockChatOpen } from "@/features/tasks/ui/taskStateModel";

/** ロックしているチャットを開くボタン（頼むボタンの行・片付けの知らせ。文は lockChatOpenOf） */
export function LockChatButton({ projectId, task, open }: { projectId: number; task: TaskSummary; open: LockChatOpen }) {
  return (
    <button type="button" className="btn" data-size="sm" onClick={() => void openLockChat(projectId, task, open.chatId)}>
      <MessageSquare size={14} aria-hidden />
      {open.label}
    </button>
  );
}
