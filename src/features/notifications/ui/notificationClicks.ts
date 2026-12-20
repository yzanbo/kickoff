import { useEffect } from "react";
import { openChatById } from "@/features/chat/ui";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { onNotificationClick } from "./native";

/** Mac の通知が押されたら開く（チャットは子チャット・ノートのチャットならその開き方で。Kickoff を起動し直したあとに前の通知が押されたときも） */
export function useNotificationTargets() {
  useEffect(
    () =>
      onNotificationClick({
        chat: (projectId, chatId) => void openChatById(projectId, chatId),
        ci: (projectId, runId) => openTarget({ kind: "ciRun", projectId, runId }),
        project: (projectId) => openTarget({ kind: "projectView", projectId, view: "chats" }),
      }),
    [],
  );
}
