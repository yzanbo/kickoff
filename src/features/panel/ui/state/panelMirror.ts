// サイドバーの別ウィンドウの中では、パネルで開く操作をそのウィンドウで行わず、メインのウィンドウに頼む（受け手は chatPanel の ui/appHosts.ts）。
// サイドバーの別ウィンドウが読むパネルの値（下書きの行・子チャットの行の「開いている」見た目）は、メインのウィンドウからの写し（chatPanel の panelFollow.ts）
import { isSidebarWindow } from "@/foundation/ui/navigation/popout";
import { postToMainWindow } from "@/foundation/ui/navigation/mainWindow";
import type { WindowMessageMap } from "@/foundation/ui/navigation/windowBus";

/**
 * サイドバーの別ウィンドウの中なら、パネルで開く操作をメインのウィンドウに頼んで true を返す（呼んだ側はそこで終える）。
 * メインのウィンドウは前に出し、閉じていれば開いてから届ける
 */
export function forwardPanelOp(op: WindowMessageMap["panelOp"]): boolean {
  if (!isSidebarWindow()) return false;
  postToMainWindow("panelOp", op);
  return true;
}
