import { useEffect, useSyncExternalStore } from "react";
import { useCommandHandler } from "@/foundation/ui/commands";
import type { PopoutRoute } from "@/foundation/ui/navigation/popout";
import { useDeclareWindowPlace } from "@/foundation/ui/navigation/windowPlace";
import { useKnownChat } from "@/features/chat/ui";
import { useNewChatDraft } from "@/features/composer/ui";
import { focusedTabOf, panelStateOf, PopoutTabWindow, subscribePanels, tabWindowPanel, type PanelTab } from "@/features/panel/ui";
import { closeTabsOfGoneDrafts } from "@/features/chatPanel/ui/drafts/panelDrafts";
import { announceWindowChats } from "@/features/chatPanel/ui/state/windowChats";
import { newChatInWindow, openNewChatInWindow } from "./newChatInWindow";
import { shownTabPlace } from "./windowPlaceModel";

type ChatsRoute = Extract<PopoutRoute, { kind: "chats" }>;

/** 移したチャットのタブ（送る前の新しいチャットはキーが下書きのキー。中身は composer の下書きの店） */
const firstTab = (route: ChatsRoute): PanelTab => (route.chatId !== undefined ? { kind: "chat", key: route.key, id: route.chatId, projectId: route.projectId } : { kind: "new", key: route.key });

/** チャットの別ウィンドウ（タブの列を持ち、ほかのチャットのタブもドラッグで足せる。欄 cwin） */
export function ChatsTabWindowPage({ route }: { route: ChatsRoute }) {
  // このウィンドウのチャットを、メインのウィンドウのチャットのパネルに出し直させない（タブは中の PopoutTabWindow が先に開く）
  useEffect(() => announceWindowChats(), []);
  const panel = tabWindowPanel(route, "cwin");
  // 本体のウィンドウが消した下書き（新しく作ったプロジェクトへ移した・プロジェクトを消した）のタブを、空のまま残さない
  useEffect(() => closeTabsOfGoneDrafts(panel), [panel]);
  // ⌘N・⌘T（新しいチャット）は、このウィンドウの新しいタブ
  useCommandHandler(newChatInWindow, () => openNewChatInWindow(panel, route.projectId));
  // このウィンドウの ⌘K は、ピントのあるペインで前に出ているタブのプロジェクトと作業場所のものを探す
  const tab = useSyncExternalStore(subscribePanels, () => focusedTabOf(panelStateOf(panel)));
  const chat = useKnownChat(tab?.kind === "chat" ? tab.id : 0);
  const draft = useNewChatDraft(tab?.kind === "new" ? tab.key : "");
  useDeclareWindowPlace(shownTabPlace(tab, { chat, draft }, route.projectId));
  return <PopoutTabWindow route={route} surface="cwin" first={firstTab as (route: PopoutRoute) => PanelTab} />;
}
