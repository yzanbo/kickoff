import type { Chat } from "@shared/chat/types";
import type { TaskSummary } from "@shared/tasks/types";
import { chatOpenPlace, openChat } from "@/features/chat/ui";
import { focusComposerWhenShown } from "@/features/composer/ui";
import { unmaximizePanels } from "@/features/panel/ui";
import { openTask } from "@/features/tasks/ui/openTargets";
import { taskChatToOpen } from "@/features/tasks/ui/taskChatModel";
import { rowOpenPlan } from "./headerTasksModel";

/**
 * タスクの 1 件の画面と、つながるチャット（taskChatToOpen）の両方を開く。
 * ピントの行き先と最大表示を解くかは rowOpenPlan。入力欄とタスクの画面の両方へは頼まない（どちらも描き終わりを待つので、入力欄へ移ったあとにタスクの画面が奪うことがある）。
 * タスクを先に開く（チャットに付いて別のタスクへ切り替わる動き useTaskChatFollow が、もう同じタスクを見て何もしないように）
 */
export function openTaskWithChat(task: TaskSummary, projectId: number, chats: readonly Chat[]): void {
  const chat = taskChatToOpen(task, projectId, chats);
  const plan = rowOpenPlan(chat && chatOpenPlace(chat));
  openTask(projectId, task.number, { focus: plan.focus === "task" });
  if (!chat) return;
  if (plan.unmaximize) unmaximizePanels.run();
  openChat(chat);
  if (plan.focus === "composer") focusComposerWhenShown(chat.id);
}
