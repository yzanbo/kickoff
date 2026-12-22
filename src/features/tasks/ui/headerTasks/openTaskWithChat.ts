import type { Chat } from "@shared/chat/types";
import type { TaskSummary } from "@shared/tasks/types";
import { chatOpenPlace, openChat } from "@/features/chat/ui";
import { focusComposerWhenShown } from "@/features/composer/ui";
import { unmaximizePanels } from "@/features/panel/ui";
import { openTask } from "@/features/tasks/ui/openTargets";
import { taskChatToOpen } from "@/features/tasks/ui/taskChatModel";

/**
 * タスクの 1 件の画面と、つながるチャット（taskChatToOpen）の両方を開く。チャットがいまのウィンドウに開くなら、隠している最大表示のパネルを解く。
 * ピントは、チャットをパネル・右の欄に開いたらその入力欄、ほかはタスクの画面へ（流れの中のカードには入力欄がなく、別ウィンドウの入力欄はここから触れない）。
 * 両方へは頼まない（どちらも描き終わりを待つので、入力欄へ移ったあとにタスクの画面が奪うことがある）。
 * タスクを先に開く（チャットに付いて別のタスクへ切り替わる動き useTaskChatFollow が、もう同じタスクを見て何もしないように）
 */
export function openTaskWithChat(task: TaskSummary, projectId: number, chats: readonly Chat[]): void {
  const chat = taskChatToOpen(task, projectId, chats);
  const place = chat && chatOpenPlace(chat);
  const toComposer = place === "tab" || place === "side";
  openTask(projectId, task.number, { focus: !toComposer });
  if (!chat) return;
  if (place !== "window") unmaximizePanels.run();
  openChat(chat);
  if (toComposer) focusComposerWhenShown(chat.id);
}
