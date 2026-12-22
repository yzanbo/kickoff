import { useChatStates, useProjectChatsWithNoteChats } from "@/features/chat/ui";
import { taskChatStates } from "./chatDotModel";

/**
 * プロジェクトのチャットと、タスクの番号 → つながるチャット（アーカイブしていないもの）の状態（行の点）。
 * タスクの行を並べる所はどこもこれを使う（ノートのチャットを数えるかが、所によって変わらないように）
 */
export function useTaskChatStates(projectId: number) {
  const chats = useProjectChatsWithNoteChats(projectId);
  const { stateOf } = useChatStates();
  return { chats, chatStates: taskChatStates(chats, stateOf) };
}
