// チャットの別ウィンドウの「新しいチャット」（chat.new の ⌘N・⌘T）: そのウィンドウに新しいチャットのタブを開く（ChatsTabWindowPage が出ている間だけ受ける）
import { commandHandler } from "@/foundation/ui/commands";
import { newChatDraft } from "@/features/composer/ui";
import { focusedTabOf, panelStateOf, type PanelTab } from "@/features/panel/ui";
import { openNewChat } from "@/features/chatPanel/ui/drafts/panelDrafts";

/** 別ウィンドウで chat.new を受ける物（受ける物がなければ、本体のウィンドウで始める） */
export const newChatInWindow = commandHandler();

/** 見ているタブのプロジェクト（チャットはそのチャットの、送る前の新しいチャットは作成先の。分からなければ null） */
export function projectOfShownTab(tab: PanelTab | undefined, draftProjectOf: (key: string) => number | undefined = (key) => newChatDraft(key)?.projectId): number | null {
  if (tab?.kind === "chat") return tab.projectId;
  if (tab?.kind === "new") return draftProjectOf(tab.key) ?? null;
  return null;
}

/**
 * ウィンドウの欄（panel）に新しいチャットのタブを開く。作成先は、ピントのあるペインで見ているタブのプロジェクト（分からなければ fallback）。
 * 作成先はタブのチップで選び直せる。書く欄は開いたタブが受け取る（NewChatPane の autoFocus）
 */
export function openNewChatInWindow(panel: string, fallback: number): void {
  openNewChat(panel, { projectId: projectOfShownTab(focusedTabOf(panelStateOf(panel))) ?? fallback });
}
