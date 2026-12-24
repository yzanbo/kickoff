import { MessageSquare } from "lucide-react";
import type { TaskSummary } from "@shared/tasks/types";
import { openLockChat } from "@/features/tasks/ui/openLockChat";
import type { LockChatOpen } from "@/features/tasks/ui/taskStateModel";

/** 作業中・待っているチャットを開くボタン（「次にやること」の枠・片付けの知らせ） */
export function LockChatButton({ projectId, task, open, className = "btn" }: { projectId: number; task: TaskSummary; open: LockChatOpen; className?: string }) {
  return (
    <button type="button" className={className} data-size="sm" onClick={() => void openLockChat(projectId, task, open.chatId)}>
      <MessageSquare size={14} aria-hidden />
      {open.label}
    </button>
  );
}
