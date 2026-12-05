// キーでいま見ているチャットに効く操作（どれも既定のキーはない）: 右の欄の開閉と、chat の chatCommands（子チャットを作成・名前を変更・アーカイブ）の相手を決めて動かす。
// サイドバーの行・ボードのカードにピントがあれば、その行が先に受ける（chatList の chatItemProps）
import type { CommandContext } from "@/foundation/ui/commands";
import { commands, useCommandHandler } from "@/foundation/ui/commands";
import { parsePopout } from "@/foundation/ui/navigation/popout";
import type { AppHost } from "@/foundation/ui/shell/points";
import { activeChatScreen, CHAT_SIDE_SURFACE, chatSidePanel, CHATS_SURFACE, chatsPanel, knownChat, runChatCommand, shownChatCommands } from "@/features/chat/ui";
import { draftScope, focusedPane, panelStateOf, parsePanelKey, tabKeysPanelKey, togglePanel, type DraftScope, type PanelTab } from "@/features/panel/ui";

/** 欄のピントのあるペインで見ているタブ（欄が閉じていれば undefined） */
function shownTabIn(key: string): PanelTab | undefined {
  const state = panelStateOf(key);
  if (!state.open) return undefined;
  const active = focusedPane(state.layout).active;
  return state.tabs.find((t) => t.key === active);
}

/** チャットのタブ・送る前の新しいチャットのタブの右の欄の範囲（ほかのタブは右の欄を持たない） */
function sideOfTab(tab: PanelTab | undefined): number | DraftScope | null {
  if (tab?.kind === "chat") return tab.id;
  if (tab?.kind === "new") return draftScope(tab.key);
  return null;
}

/** メインのウィンドウの真ん中がチャットの画面（プロジェクトの「チャット」）か */
const showsChatPanel = (ctx: CommandContext): ctx is CommandContext & { projectId: number } =>
  ctx.window === "main" && ctx.projectId !== null && (ctx.route?.name === "chat" || ctx.route?.name === "newChat" || (ctx.route?.name === "project" && ctx.route.tab === "chats"));

/**
 * いま見ているチャットの画面の右の欄の範囲（チャットか下書き。右の欄を持たない画面なら null）。ピントのある（なければ最後に触った）欄で決める（⌘W と同じ）:
 * 右の欄ならその欄、チャットのパネル・チャットの別ウィンドウなら見ているタブ。欄の外（サイドバー・ツールパネル・下のパネル）なら、メインのウィンドウのチャットのパネルで見ているタブ
 */
export function shownSide(ctx: CommandContext): number | DraftScope | null {
  const key = tabKeysPanelKey();
  const at = key === undefined ? undefined : parsePanelKey(key);
  if (at?.surface === CHAT_SIDE_SURFACE) return at.scope as number | DraftScope;
  if (key !== undefined && (at?.surface === CHATS_SURFACE || at?.surface === "cwin")) return sideOfTab(shownTabIn(key));
  return showsChatPanel(ctx) ? sideOfTab(shownTabIn(chatsPanel(ctx.projectId))) : null;
}

/**
 * いま見ているチャット: ピントのある（なければ最後に押した）チャットの画面（右の欄の子チャット・ノートのチャットも）。画面の外なら、
 * 子チャットの別ウィンドウはそのチャット、右の欄で子チャットのタブを見ていればその子チャット、ほかは右の欄を持つチャット（shownSide）。送る前の新しいチャットは null
 */
export function shownChatId(ctx: CommandContext): number | null {
  const screen = activeChatScreen();
  if (screen) return screen.chatId;
  const popout = ctx.window === "popout" ? parsePopout(location.hash) : undefined;
  if (popout?.kind === "chat") return popout.chatId;
  const key = tabKeysPanelKey();
  const tab = key !== undefined && parsePanelKey(key)?.surface === CHAT_SIDE_SURFACE ? shownTabIn(key) : undefined;
  if (tab?.kind === "child") return tab.childId;
  const side = shownSide(ctx);
  return typeof side === "number" ? side : null;
}

/** 右の欄の開閉（チャットの見出しの右端のボタンと同じ。右の欄を持たない画面では何もしない） */
export const toggleSideCommand = commands.item({
  id: "chatPanel.toggleSide",
  title: "右の欄の開閉",
  windows: "both",
  run: (ctx) => {
    const side = shownSide(ctx);
    if (side === null) return false;
    togglePanel(chatSidePanel(side));
  },
});

/** chat の chatCommands を、いま見ているチャットで受ける（どのウィンドウでも） */
function useShownChatCommands() {
  useCommandHandler(shownChatCommands, (action, ctx) => {
    const id = shownChatId(ctx);
    const chat = id === null ? undefined : knownChat(id);
    return chat ? runChatCommand(action, chat) : false;
  });
}

export const shownChatHost: AppHost = { id: "chatPanel.shownChat", windows: "both", useEffect: useShownChatCommands };
