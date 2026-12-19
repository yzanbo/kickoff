import { createContext, useContext } from "react";
import type { ChatSelection } from "@/features/chatList/ui";

/** サイドバーの選んだチャット（Sidebar が chatList の useChatSelectionState で作って置き、行とまとめて操作する欄が読む） */
export const SidebarSelectionContext = createContext<ChatSelection | null>(null);
/** サイドバーの選んだチャットを読む（chat の useChatSelection は最後に選び直したチャット（表示選択）で、別のもの） */
export const useSidebarSelection = () => useContext(SidebarSelectionContext);
