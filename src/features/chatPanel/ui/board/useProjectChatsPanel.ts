import { useEffect, useEffectEvent, useRef } from "react";
import type { Chat } from "@shared/chat/types";
import { open as openTarget } from "@/foundation/ui/navigation/open";
import { navigate, parse, type ReopenRoute } from "@/foundation/ui/navigation/router";
import { useBoardFocus } from "./useBoardFocus";
import { shouldFollowShownTab } from "./shownTabUrl";
import { openNewChat } from "@/features/chatPanel/ui/drafts/panelDrafts";
import { chatTab, openTab, reopenOf, focusedPane, usePanel } from "@/features/panel/ui";

/** チャットを URL にする（サイドバーで強調され、戻る・進むで行き来できる） */
const showInUrl = (chat: Pick<Chat, "id" | "project_id">) => openTarget({ kind: "chat", projectId: chat.project_id, chatId: chat.id });

/**
 * プロジェクトの「チャット」タブのパネル（kanban:<プロジェクト>）。新しいチャットはそのプロジェクトで始め、送ったチャットを URL にする（欄の決まり。chatSurfaces.ts）。
 * サイドバー・検索などから開いたチャット・新しいチャット（focus）をパネルで開く
 */
export function useProjectChatsPanel({ projectId, focus }: { projectId: number; focus?: ReopenRoute }) {
  const panel = usePanel("kanban", projectId);
  // サイドバー・検索などから開いたチャット・新しいチャットを、パネルで開く
  useBoardFocus(
    focus,
    (target) => {
      if (target.name === "chat") {
        const tab = chatTab({ id: target.chatId, project_id: target.projectId }, target.focus);
        openTab(panel.key, tab, reopenOf(tab));
      } else openNewChat(panel.key, { projectId: target.projectId, group: target.group, worktree: target.worktree });
    },
  );
  useShownChatInUrl(panel, projectId);
  return panel;
}

/**
 * タブで選んだチャットを URL にする（サイドバーの行も選択中として強調される。カードから開いたチャットと同じ）。
 * 見るのは、ピントのあるペインで表示中のタブ。変わったときだけ画面移動として履歴に積み、チャットでないタブ
 * （新しいチャット・ブラウザ・ターミナル）にしたらチャットタブの URL に戻して、サイドバーの強調を外す。
 * 変えるかは shouldFollowShownTab（はじめて描いたとき・ほかのプロジェクトの画面へ移る途中は変えない）
 */
function useShownChatInUrl(panel: ReturnType<typeof usePanel>, projectId: number) {
  const shown = panel.panelOpen ? focusedPane(panel.layout).active : null;
  const shownTab = shown === null ? undefined : panel.tabs.find((t) => t.key === shown);
  // タブが覚えているチャットの ID とプロジェクト（一覧にまだ届いていないチャットでも引ける）
  const chat = shownTab?.kind === "chat" ? { id: shownTab.id, project_id: shownTab.projectId } : undefined;
  const prev = useRef<string | null | undefined>(undefined);
  const showShown = useEffectEvent(() => {
    const follow = shouldFollowShownTab({ prev: prev.current, shown, projectId, current: parse(location.hash) });
    prev.current = shown;
    if (!follow) return;
    if (chat) showInUrl(chat);
    else navigate({ name: "project", id: projectId, tab: "chats" });
  });
  // 表示中のタブが変わったときだけ（チャットの中身が変わっても URL は変えない）
  useEffect(() => {
    showShown();
  }, [shown]);
}
