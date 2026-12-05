// 次・前のタブ（⌘} / ⌘{）: ピントのある欄（⌘W と同じ tabKeysPanelKey）の、ピントのあるペインで、見た目の並びの隣のタブを表示する。端では反対の端へ回る
import { stepItem } from "@/foundation/ui/kit/list/useRovingList";
import { focusedPane } from "@/features/panel/ui/layout/paneTree";
import { overlayOpen, tabKeysPanelKey } from "@/features/panel/ui/panelHost";
import { showTab } from "@/features/panel/ui/state/actions";
import { panelStateOf } from "@/features/panel/ui/state/panelStore";
import { shownTabOrder, tabButtonOf } from "./shownTabOrder";

/**
 * ピントのある欄で隣のタブを表示し、そのタブにピントを移す（前のタブの中身にあったピントは、隠れて消えるため）。
 * ダイアログ・メニューが開いている・欄が閉じている・動く先がないときは何もしない（false）
 */
export function showNeighborTab(step: 1 | -1): boolean {
  const panel = overlayOpen() ? undefined : tabKeysPanelKey();
  if (panel === undefined) return false;
  const state = panelStateOf(panel);
  const pane = focusedPane(state.layout);
  const next = state.open ? stepItem(shownTabOrder(panel, pane.id) ?? pane.tabs, pane.active, step) : null;
  if (next === null) return false;
  showTab(panel, next);
  tabButtonOf(panel, pane.id, next)?.focus();
  return true;
}
