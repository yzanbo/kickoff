// chatPanel の画面の API（ほかの機能から読むもの）
import { storage } from "./storage";

declare module "@/foundation/ui/shell/points" {
  interface AppDialogMap {
    /** 新しいチャットを始める（⌘N と同じ。./appHosts.ts が、開いている・サイドバーで選んでいるプロジェクトで始める） */
    newChat: null;
  }
}

/** ほかの機能も読む保存の設定（宣言は ./storage.ts） */
export const chatPanelSettings = { projectBrowserSession: storage.settings.projectBrowserSession } as const;
export { startDraftWindows } from "./drafts/draftWindows";
export { startReturnedDrafts } from "./drafts/returnedDrafts";
export { useDraftTabSpots, type PlacedDraft } from "./drafts/panelDrafts";
export { useVisibleChildChats, useVisibleChildChatsOf } from "./visibleChildChats";
export { publishVisibleChildChats } from "./childChatsRelay";
export { panelFollow, useDraftPlacesArrived } from "./panelFollow";
export { holdChatsElsewhere } from "./state/windowChats";
export { chatSideAdds, type ChatSideAdd, type ChatSideAddProps } from "./chatSideAdds";
export { useDraftSide } from "./agents/draftSide";
export { openSeededChat } from "./openSeededChat";
export { useChatsTabLinks } from "./board/boardChats";
export { useDraftMenu } from "./drafts/useDraftMenu";
export { useDraftSelected } from "./drafts/useDraftSelected";
export { draftBodyOf, draftTitleOf, hasDraftAttachments, openDraft, setDraftGroup, useAllDrafts } from "./drafts/panelDrafts";
