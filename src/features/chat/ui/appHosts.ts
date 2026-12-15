// chat がアプリの根に置く物: チャットの AI が頼んだノート・家系のチャットを開く（kickoff_chat の open_note・open_chat など）と、
// 中央・右の欄のチャットの表示選択の監視・別ウィンドウへの受け渡し
import type { AppHost } from "@/foundation/ui/shell/points";
import { useAiOpenRequests } from "./open/aiOpenRequests";
import { useMainChatSelectionHost, usePopoutChatSelectionHost } from "./selection/chatSelection";

export const aiOpenRequestsHost: AppHost = { id: "aiOpenRequests", windows: "main", useEffect: useAiOpenRequests };

export const chatSelectionHosts: AppHost[] = [
  { id: "chat.selectionMain", windows: "main", useEffect: useMainChatSelectionHost },
  { id: "chat.selectionPopout", windows: "popout", useEffect: usePopoutChatSelectionHost },
];
