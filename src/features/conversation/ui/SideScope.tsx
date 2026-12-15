import type { ReactNode } from "react";
import { SideSelectionAttach } from "@/features/conversation/ui/messages/SelectionAttach";
import { MainChatContext, ViewingChatContext } from "@/features/chat/ui";
import { TOOL_PANEL_SCOPE_SELECTOR } from "@/features/projects/ui";

/** ツールパネルの枠の要素（App が描く <aside data-tool-panel-scope>） */
export const toolPanelScopeContainer = (): Element | null => document.querySelector(TOOL_PANEL_SCOPE_SELECTOR);

/**
 * 別ウィンドウの中身を、チャットの画面の右の欄と同じく「メインのチャット」（mainChatId。別ウィンドウを開いたチャット）に足せるようにする:
 * 右クリックの「メインのチャット」の組（MainChatContext）と、選んだときの「チャットに追加」（ウィンドウ全体で。足すのはメインのウィンドウのそのチャット）。
 * メインのチャットが分からない（チャットから開いていないノート）ときは何もしない
 */
export function SideScope({ mainChatId, children }: { mainChatId: number | null; children: ReactNode }) {
  if (mainChatId === null) return children;
  return (
    <MainChatContext.Provider value={mainChatId}>
      {children}
      <SideSelectionAttach mainChatId={mainChatId} container={() => document.body} />
    </MainChatContext.Provider>
  );
}

/**
 * メインのウィンドウのツールパネルで選んだものを「いま見ているチャット」に足せるようにする包み。
 * 真ん中の画面がチャットでないとき（viewingChatId が null）やツールパネルが閉じているとき（open が false）でも
 * Provider 自体は外さず値だけを替える（外すとツールパネルが作り直され、開いているブラウザのページや書きかけが消えるため）。
 * 選んだときの浮かぶボタンはチャットを見ていてパネルが開いているときだけ描き、範囲は開いているツールパネルの枠だけにする
 */
export function ToolPanelChatScope({ viewingChatId, open = true, children }: { viewingChatId: number | null; open?: boolean; children: ReactNode }) {
  return (
    <MainChatContext.Provider value={viewingChatId}>
      <ViewingChatContext.Provider value={viewingChatId}>
        {children}
        {viewingChatId !== null && open && <SideSelectionAttach mainChatId={viewingChatId} container={toolPanelScopeContainer} excludeNoteChat />}
      </ViewingChatContext.Provider>
    </MainChatContext.Provider>
  );
}
