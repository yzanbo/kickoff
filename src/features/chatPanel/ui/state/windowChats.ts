// チャットの別ウィンドウにあるチャットを、メインのウィンドウのチャットのパネルに出し直さない。
// 別ウィンドウは、開いたとき・送ってチャットができたとき・メインのウィンドウが起動し直したとき（mainWindowReady）に自分のチャットのタブを知らせ、
// メインのウィンドウは表示だけ消したことにする（どのプロジェクトの画面を出していても受ける。出していないパネルの分も覚える）
import { onPopoutReopened, type PopoutRoute } from "@/foundation/ui/navigation/popout";
import { windowBus, type WindowBus } from "@/foundation/ui/navigation/windowBus";
import { allPanels, chatKey, closeTab, parsePanelKey, syncPanel } from "@/features/panel/ui";
import { chatsPanel } from "@/features/chat/ui";
import type { LinkInput } from "./linkedTabs";

/** 別ウィンドウにあるチャット（どのチャットのパネルの、どのチャットか） */
export interface HeldChat {
  panel: string;
  chatId: number;
}

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** チャットの別ウィンドウにあるチャットのタブ（メインのウィンドウはチャットのパネルに出し直さない。state/windowChats.ts） */
    chatWindowTabs: { chats: HeldChat[] };
  }
}

/** このウィンドウのチャットの別ウィンドウの欄（cwin）にあるチャットのタブ */
function windowChats(): HeldChat[] {
  return [...allPanels()].flatMap(([key, s]) =>
    parsePanelKey(key)?.surface === "cwin" ? s.tabs.flatMap((t) => (t.kind === "chat" ? [{ panel: chatsPanel(t.projectId), chatId: t.id }] : [])) : [],
  );
}

/** チャットの別ウィンドウ: このチャットは、このウィンドウにある */
export const announceWindowChat = (projectId: number, chatId: number, bus: WindowBus = windowBus): void =>
  bus.post("chatWindowTabs", { chats: [{ panel: chatsPanel(projectId), chatId }] });

/**
 * チャットの別ウィンドウ: いまのチャットのタブをメインのウィンドウに知らせ、メインのウィンドウが起動し直したら知らせ直す。やめるときは返り値を呼ぶ。
 * もう開いているときにまた開かれたら、渡されたチャットだけを知らせる（⌘K の ⌘Enter は、メインのウィンドウのタブを閉じずに開く。
 * 全部を知らせ直すと、利用者がメインのウィンドウでも開いたチャットまで閉じる）
 */
export function announceWindowChats(route: Extract<PopoutRoute, { kind: "chats" }>, bus: WindowBus = windowBus): () => void {
  const announce = () => {
    const chats = windowChats();
    if (chats.length > 0) bus.post("chatWindowTabs", { chats });
  };
  announce();
  const offs = [
    bus.on("mainWindowReady", announce),
    onPopoutReopened(route, ({ projectId, chatId }) => chatId !== undefined && announceWindowChat(projectId, chatId, bus), bus),
  ];
  return () => {
    for (const off of offs) off();
  };
}

/** メインのウィンドウ: 別ウィンドウにあるチャットは、チャットのパネルにタブがあれば後始末なしで閉じ、連動で足し直さないよう表示だけ消したことにする */
export function holdChatsElsewhere(chats: readonly HeldChat[]): void {
  for (const { panel, chatId } of chats) {
    const key = chatKey(chatId);
    if (allPanels().get(panel)?.tabs.some((t) => t.key === key)) closeTab(panel, key, { dismiss: true, keep: true });
    syncPanel(panel, { held: [chatId] } satisfies LinkInput);
  }
}
