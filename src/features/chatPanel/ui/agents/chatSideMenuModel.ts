// 右の欄の「＋ ▾」（AgentPanelAdds）に、プロジェクトの画面を出すかの決め方（純粋な関数）
import type { ChatSideAdd } from "@/features/chatPanel/ui/chatSideAdds";

/**
 * 右の欄に置ける画面か、持ち主が代わりのものを出す画面（右の欄に置けない変更も）だけ。
 * メインウィンドウではツールバーからツールパネルに開けて二重になるので、持ち主が出すと決めたもの（inMainWindow）だけ。ツールバーのない別ウィンドウでは全部
 */
export function inChatSideMenu(view: { places: readonly string[] }, add: Pick<ChatSideAdd, "inMainWindow"> | undefined, popout: boolean): boolean {
  if (!view.places.includes("chatSide") && add === undefined) return false;
  return popout || add?.inMainWindow === true;
}
