// チャットの別ウィンドウの中身の所（⌘K が探すプロジェクトと作業場所）の決め方（計算だけ。描く部品が useDeclareWindowPlace で宣言する）
import type { Chat } from "@shared/chat/types";
import type { WindowPlace } from "@/foundation/ui/navigation/windowPlace";
import type { NewChatDraft } from "@/features/composer/ui";
import type { PanelTab } from "@/features/panel/ui";

type ChatWhere = Pick<Chat, "id" | "project_id" | "worktree_path">;

/** チャットの所（そのチャットとプロジェクトと作業場所。知らないチャットなら null = 宣言しない） */
export const chatPlace = (chat: ChatWhere | undefined): WindowPlace | null => (chat ? { projectId: chat.project_id, worktree: chat.worktree_path, chatId: chat.id } : null);

/**
 * タブの列のあるチャットの別ウィンドウの所: ピントのあるペインで前に出ているタブ（チャットはそのチャットの、送る前の新しいチャットは作成先のプロジェクトと
 * 始める作業場所。⌘N の作成先と同じタブ）。チャットをまだ知らなければタブのプロジェクト（作業場所はツールパネルのもの）、
 * どれでもなければ fallback（ウィンドウを開いたときのプロジェクト）
 */
export function shownTabPlace(
  tab: PanelTab | undefined,
  { chat, draft }: { chat: ChatWhere | undefined; draft: Pick<NewChatDraft, "projectId" | "worktree"> | undefined },
  fallback: number,
): WindowPlace {
  if (tab?.kind === "chat") return chatPlace(chat) ?? { projectId: tab.projectId, chatId: tab.id };
  if (tab?.kind === "new" && draft) return { projectId: draft.projectId, worktree: draft.worktree ?? null };
  return { projectId: fallback };
}
