import { canPopout, openPopout } from "@/foundation/ui/navigation/popout";
import type { PanelPageOps, PanelTab } from "@/features/panel/ui/usePanel";
import { overlayOpen, tabKeysPanelKey } from "@/features/panel/ui/panelHost";
import { closeTab } from "@/features/panel/ui/state/actions";
import { focusedTabOf } from "@/features/panel/ui/state/panelState";
import { panelStateOf } from "@/features/panel/ui/state/panelStore";
import { kindOf } from "@/features/panel/ui/state/panelStore";

/** 別ウィンドウで開けるタブか（Mac のアプリで、チャットの画面の右の欄のサブエージェント・変更・ファイルなどのタブと、パネルのブラウザ・ターミナルのタブ） */
export const canPopOut = (tab: PanelTab | undefined, panel: string): boolean => canPopout() && tab !== undefined && kindOf(tab).popout?.(tab, panel) !== undefined;

/**
 * タブを別ウィンドウで開き、開けたら欄からは閉じる（別ウィンドウへ移す。同じものがもう開いていれば、それを前に出す。開けなければタブを残す）。
 * 閉じるときは後始末をしない（ターミナルのシェルは止めず、移した先がつなぎ直す）。at はウィンドウを置く画面の位置（タブをウィンドウの外へドラッグして離した所）。
 * 別ウィンドウで開けないタブ（チャットなど）・ブラウザで開いた画面では何もしない
 */
export function popOutTab(panel: Pick<PanelPageOps, "key" | "closeTab">, tabKey: string, at: { x: number; y: number } | null = null) {
  const tab = panelStateOf(panel.key).tabs.find((t) => t.key === tabKey);
  const target = canPopout() && tab ? kindOf(tab).popout?.(tab, panel.key) : undefined;
  if (!tab || !target) return;
  void openPopout(target.route, target.title, at).then((opened) => {
    // チャットのタブは、サイドバーとの連動で足し直されないよう「表示だけ消した」ことにする（種類の popout の dismiss。チャットのパネルに戻せば、また出る）
    if (opened) panel.closeTab(tabKey, { dismiss: target.dismiss === true, keep: true });
  });
}

// タブを別ウィンドウで開くキー（panel.popOutTab。既定はない）: ピントのある欄（⌘W と同じ tabKeysPanelKey）の、ピントのあるペインで見ているタブを、
// タブの右クリックの「別ウィンドウで開く」と同じに開く。開けないタブ・欄が閉じている・ダイアログやメニューが開いている間は何もしない（false）
export function popOutFocusedTab(): boolean {
  const panel = overlayOpen() ? undefined : tabKeysPanelKey();
  if (panel === undefined) return false;
  const state = panelStateOf(panel);
  const tab = state.open ? focusedTabOf(state) : undefined;
  if (!tab || !canPopOut(tab, panel)) return false;
  popOutTab({ key: panel, closeTab: (key, opts) => closeTab(panel, key, opts) }, tab.key);
  return true;
}
