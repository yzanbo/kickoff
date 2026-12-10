import { newChildTab, openTab, parsePanelKey, type PanelController } from "@/features/panel/ui";
import { useKnownChat } from "@/features/chat/ui";

/**
 * 右の欄の「新しい子チャット」を開く操作（右の欄の新しいタブのボタンと、タブがないときの案内が使う。欄のチャットが子チャットを作れるときだけ。ほかは null）。
 * 作れないのは、欄のチャットが分からない・ノートのチャット・アーカイブ済み（チャット欄の送信ボタンの右の子チャットのボタンと同じ）
 */
export function useNewChild(panel: PanelController): (() => void) | null {
  const at = parsePanelKey(panel.key);
  const chatId = at && typeof at.scope === "number" ? at.scope : 0;
  const chat = useKnownChat(chatId);
  if (!chat || chat.note_path || chat.archived_at !== null) return null;
  return () => openTab(panel.key, newChildTab({ chatId: chat.id, projectId: chat.project_id }));
}
