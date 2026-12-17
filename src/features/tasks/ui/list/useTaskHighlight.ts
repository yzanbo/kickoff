import type { Chat } from "@shared/chat/types";
import { useRoute } from "@/foundation/ui/navigation/router";
import { useKnownChats } from "@/features/chat/ui";
import { useVisibleChildChatsOf } from "@/features/chatPanel/ui";
import { highlightedTaskNumbers, visibleChatIds } from "./highlightModel";

/** centerId（中央のチャット。null = チャットのない画面）と、その右の欄で見えている子チャットの ID（visibleChatIds の並び） */
export function useVisibleChatIdsOf(centerId: number | null): number[] {
  return visibleChatIds(centerId, useVisibleChildChatsOf(centerId));
}

/**
 * いま見えているチャットの ID とチャット（並びの順）と、灰色の地を付けるタスクの番号（見えているチャットの、一覧のプロジェクトのタスク。サイドバーで灰色になる行と同じチャット）。
 * 中央のチャットは useRoute（別ウィンドウでも、一覧はメインのウィンドウの URL の RouteContext の内側にある）、右の欄の子チャットは useVisibleChildChatsOf で読む。
 * 別ウィンドウでは中央のチャットの詳細を読んでいないので、一覧にないチャット（アーカイブ済み）は行を取って引く
 */
export function useTaskHighlight(projectId: number): { visible: number[]; chats: readonly Chat[]; highlighted: ReadonlySet<number> } {
  const route = useRoute();
  const visible = useVisibleChatIdsOf(route.name === "chat" ? route.chatId : null);
  const chats = useKnownChats(visible, { fetch: true });
  return { visible, chats, highlighted: highlightedTaskNumbers(chats, projectId) };
}
