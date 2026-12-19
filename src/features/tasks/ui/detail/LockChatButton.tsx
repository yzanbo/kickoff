import { MessageSquare } from "lucide-react";
import { openChatById } from "@/features/chat/ui";
import type { LockChatOpen } from "@/features/tasks/ui/taskStateModel";

/** ロックしているチャットを開くボタン（頼むボタンの行・片付けの知らせ。文は lockChatOpenOf） */
export function LockChatButton({ projectId, open }: { projectId: number; open: LockChatOpen }) {
  return (
    <button type="button" className="btn" data-size="sm" onClick={() => void openChatById(projectId, open.chatId)}>
      <MessageSquare size={14} aria-hidden />
      {open.label}
    </button>
  );
}
