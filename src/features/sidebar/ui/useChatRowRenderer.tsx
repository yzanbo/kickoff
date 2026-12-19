import type { ComponentProps } from "react";
import { useRoute } from "@/foundation/ui/navigation/router";
import { openChat, useChatStates } from "@/features/chat/ui";
import { useVisibleChildChats } from "@/features/chatPanel/ui";
import { ChatRow } from "./ChatRow";
import type { RowEntry } from "./rowTableModel";

/** 行ごとに変える ChatRow の props のうち、行の表にないもの（子チャットの開閉・並べ替え） */
type RowExtras = Pick<ComponentProps<typeof ChatRow>, "after" | "reorder">;

/**
 * サイドバーのチャットの行の配線（プロジェクトの一覧と要対応で共通）: 開いている行（URL と、右の欄で見えている子チャット）・状態。
 * 子チャットは設定の開き方（右の欄 / 別ウィンドウ）で開く。名前の変更とメニューは、サイドバーの店で 1 つだけ持つ（ChatRow・SidebarRowMenu）
 */
export function useChatRowRenderer() {
  const route = useRoute();
  // 右の欄で見えている子チャットも、開いている行にする（タブと同じく、どれを開いているか分かるように）
  const shownChildren = useVisibleChildChats();
  const { stateOf } = useChatStates();
  const renderRow = (row: RowEntry, extras: RowExtras = {}) => {
    const { chat } = row;
    return (
      <ChatRow
        key={row.key}
        row={row}
        state={stateOf(chat)}
        active={(route.name === "chat" && route.chatId === chat.id) || shownChildren.has(chat.id)}
        onOpen={chat.parent_chat_id !== null ? () => openChat(chat) : undefined}
        {...extras}
      />
    );
  };
  return { renderRow };
}
