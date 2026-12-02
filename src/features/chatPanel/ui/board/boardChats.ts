import type { Chat } from "@shared/chat/types";
import { open } from "@/foundation/ui/navigation/open";
import { useDraftsInPanels, type PlacedDraft } from "@/features/chatPanel/ui/drafts/panelDrafts";
import { panelKey } from "@/features/panel/ui";

/** プロジェクトのボードからチャットを開く先（「チャット」タブへ移って開く。パネルはそのタブが持つ） */
export interface BoardChats {
  /** ボードに出す下書き（このプロジェクトのパネルとチャット欄で書いている途中のもの） */
  drafts: readonly PlacedDraft[];
  /** カード・行・右クリックの「開く」 */
  open: (chat: Chat) => void;
}

/** 「チャット」タブへ移って開く（ボードは下書きを出すだけ） */
export function useChatsTabLinks(projectId: number): BoardChats {
  const drafts = useDraftsInPanels([panelKey("kanban", projectId), panelKey("side", projectId)]);
  return {
    drafts,
    open: (chat) => open({ kind: "chat", projectId: chat.project_id, chatId: chat.id }),
  };
}
