import { useState } from "react";
import type { TaskPhase } from "@shared/chat/chatTask";
import type { TaskSummary } from "@shared/tasks/types";
import { reloadTaskBoard, useTaskBoard } from "@/features/tasks/ui/stores";
import { useTaskChatStates } from "@/features/tasks/ui/useTaskChatStates";
import { headerTasksView } from "./headerTasksModel";
import { openTaskWithChat } from "./openTaskWithChat";

/**
 * 見出しのタスクの一覧の状態と操作。一覧の店は、ポップオーバーを描いている間だけ使う（一覧を読むとコアが置き場を読み直すので、閉じている間は読まない）。
 * 完了・取消の開閉は覚えず、開くたびに畳んだ状態から始める（ツールパネルの一覧の覚え ui:fold とは分ける）
 */
export function useHeaderTasks(projectId: number, close: () => void) {
  const board = useTaskBoard(projectId);
  const { chats, chatStates } = useTaskChatStates(projectId);
  const [opened, setOpened] = useState<ReadonlySet<TaskPhase>>(new Set());
  return {
    view: headerTasksView(board, opened),
    chatStates,
    togglePhase: (phase: TaskPhase) =>
      setOpened((before) => {
        const next = new Set(before);
        if (!next.delete(phase)) next.add(phase);
        return next;
      }),
    retry: () => reloadTaskBoard(projectId),
    openRow: (task: TaskSummary) => {
      close();
      openTaskWithChat(task, projectId, chats);
    },
  };
}
