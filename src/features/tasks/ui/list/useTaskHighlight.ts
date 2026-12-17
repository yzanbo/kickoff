import { useRoute } from "@/foundation/ui/navigation/router";
import { useKnownChats } from "@/features/chat/ui";
import { useVisibleChildChats } from "@/features/chatPanel/ui";
import { highlightedTaskNumbers, visibleChatIds } from "./highlightModel";

/**
 * 灰色の地を付けるタスクの番号（いま見えているチャットの、一覧のプロジェクトのタスク。サイドバーで灰色になる行と同じチャット）。
 * 中央のチャットは useRoute（別ウィンドウでも、一覧はメインのウィンドウの URL の RouteContext の内側にある）、右の欄の子チャットは useVisibleChildChats で読む。
 * 別ウィンドウでは中央のチャットの詳細を読んでいないので、一覧にないチャット（アーカイブ済み）は行を取って引く
 */
export function useTaskHighlight(projectId: number): ReadonlySet<number> {
  const route = useRoute();
  const children = useVisibleChildChats();
  const chats = useKnownChats(visibleChatIds(route.name === "chat" ? route.chatId : null, children), { fetch: true });
  return highlightedTaskNumbers(chats, projectId);
}
