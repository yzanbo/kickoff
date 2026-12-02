// childChats がアプリの根に置く物: チャットの AI が頼んだ下書きを家系のチャットの入力欄に入れる（kickoff_chat の add_draft）・
// 頼んだまとめが書けたら親チャットの入力欄に入れる（child_handoff_due）と、
// 別ウィンドウから頼まれた子チャットの操作（聞く子チャットを開く・子チャットを開く・子チャットから親へ）の受け手
import { useEffect } from "react";
import type { AppHost } from "@/foundation/ui/shell/points";
import { onWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { knownChat, openAskChild, openChat } from "@/features/chat/ui";
import { useServerEvent } from "@/foundation/ui/api/events";
import { useAiDraftRequests } from "./aiDraftRequests";
import { putAutoHandBack } from "./handBack";
import { handBackToParent, revealInParent, revealChildCard } from "./askChild";

function useChildWindowMessages() {
  useEffect(() => {
    const offs = [
      onWindowMessage("askChild", (m) => openAskChild(m)),
      onWindowMessage("openChild", (m) => {
        const chat = knownChat(m.chatId);
        if (chat) openChat(chat, "side");
      }),
      onWindowMessage("childToParent", (m) => {
        const child = knownChat(m.childId);
        if (!child) return;
        if (m.action === "reveal") revealInParent(child, m.eventId);
        else if (m.action === "card") revealChildCard(child);
        else handBackToParent(child, m.text ?? "");
      }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, []);
}

/** 頼んだまとめが書けた知らせを受けて、親チャットの入力欄に入れる（メインのウィンドウだけ。開いているウィンドウの数だけ入れないように） */
function useAutoHandBack() {
  useServerEvent("child_handoff_due", (e) => void putAutoHandBack(e.chat_id, e.turn_event_id));
}

export const childChatsHosts: AppHost[] = [
  { id: "childChats.autoHandBack", windows: "main", useEffect: useAutoHandBack },
  { id: "aiDraftRequests", windows: "main", useEffect: useAiDraftRequests },
  { id: "childChats.windowMessages", windows: "main", useEffect: useChildWindowMessages },
];
