import { useEffect } from "react";
import { openChatById } from "@/features/chat/ui";
import { revealPage } from "@/foundation/ui/lib/overlays";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { onNotificationClick } from "./native";

/** 開く前に、設定など上に重ねて開いているものを閉じる（開いたままだと、押した通知のものが後ろに隠れる） */
const inView =
  <A extends unknown[]>(open: (...args: A) => void) =>
  (...args: A): void => {
    revealPage();
    open(...args);
  };

/** Mac の通知が押されたら開く（チャットは子チャット・ノートのチャットならその開き方で。Kickoff を起動し直したあとに前の通知が押されたときも） */
export function useNotificationTargets() {
  useEffect(
    () =>
      onNotificationClick({
        chat: inView((projectId, chatId) => void openChatById(projectId, chatId)),
        ci: inView((projectId, runId) => void openTarget({ kind: "ciRun", projectId, runId })),
        project: inView((projectId) => void openTarget({ kind: "projectView", projectId, view: "chats" })),
      }),
    [],
  );
}
