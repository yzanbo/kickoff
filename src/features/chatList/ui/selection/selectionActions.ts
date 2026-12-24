import type { Chat } from "@shared/chat/types";
import type { ChatGroup } from "@shared/groups/types";
import { confirmArchiveChats, confirmDeleteChats, markChatsSeen } from "@/features/chat/ui";
import { moveChatsToGroup } from "@/features/chatList/ui/dropActions";

/**
 * 選んだチャット picked へのまとめての操作（下の欄のボタンと、選んだ行の右クリックのメニュー）。groups は移せるグループ（picked のプロジェクトのもの）。
 * deselect には済んだものの ID だけを渡して、選んだものから外す: やめた・断られたものは、選び直さずにもう一度操作できるように選んだまま残し、
 * 送っている間に選んだものも残す
 */
export function selectionActions(picked: readonly Chat[], groups: readonly ChatGroup[], deselect: (ids: readonly number[]) => void) {
  const settle = { onSettled: (done: readonly Chat[]) => deselect(done.map((c) => c.id)) };
  return {
    archive: () => confirmArchiveChats(picked, settle),
    seen: () => markChatsSeen(picked, settle),
    remove: () => confirmDeleteChats(picked, settle),
    move: (groupId: number | null) => moveChatsToGroup(picked, groupId, groups, settle),
  };
}
