import { canPopout, openPopout, popoutPath, type PopoutRoute } from "@/foundation/ui/navigation/popout";
import { thisWindowId } from "@/foundation/ui/navigation/windowId";
import type { PanelTab } from "@/features/panel/ui/usePanel";
import { tabKeysTarget } from "@/features/panel/ui/panelHost";
import { closeTab } from "@/features/panel/ui/state/actions";
import { focusedTabOf } from "@/features/panel/ui/state/panelState";
import { panelStateOf } from "@/features/panel/ui/state/panelStore";
import { kindOf, surfaceSpecOf } from "@/features/panel/ui/state/panelStore";

/** 別ウィンドウで開けるタブか（Mac のアプリで、チャットの画面の右の欄のサブエージェント・子チャット・ノートなどのタブと、パネルのチャット・ブラウザ・ターミナルのタブ） */
export const canPopOut = (tab: PanelTab | undefined, panel: string): boolean =>
  canPopout() && tab !== undefined && (surfaceSpecOf(panel)?.popOut?.can(panel) ?? kindOf(tab).popout?.(tab, panel) !== undefined);

/**
 * タブを移す先（here は、いまのウィンドウの ID）。タブの列のある別ウィンドウは、始まりのタブが同じなら行き先も同じになる。そのウィンドウの中から始まりのタブをまた外へ出すと、
 * 行き先が自分自身になり、前に出るだけで元のタブは閉じてどこにも出なくなるので、again を付けて別のウィンドウにする
 */
export const apartFrom = (here: string, route: PopoutRoute): PopoutRoute => (popoutPath(route) === here ? ({ ...route, again: 1 } as PopoutRoute) : route);

/**
 * 欄 panel（panelKey）のタブを別ウィンドウで開き、開けたら欄からは閉じる（別ウィンドウへ移す。同じものがもう開いていれば、それを前に出す。開けなければタブを残す）。
 * 閉じるときは後始末をしない（ターミナルのシェルは止めず、移した先がつなぎ直す）。at はウィンドウを置く画面の位置（タブをウィンドウの外へドラッグして離した所）。
 * 別ウィンドウで開けないタブ（チャットなど）・ブラウザで開いた画面では何もしない
 */
export function popOutTab(panel: string, tabKey: string, at: { x: number; y: number } | null = null) {
  const tab = panelStateOf(panel).tabs.find((t) => t.key === tabKey);
  const own = surfaceSpecOf(panel)?.popOut;
  if (own) {
    if (tab && canPopOut(tab, panel)) own.run(tab, panel, at);
    return;
  }
  const target = canPopout() && tab ? kindOf(tab).popout?.(tab, panel) : undefined;
  if (!tab || !target) return;
  void openPopout(apartFrom(thisWindowId(), target.route), target.title, at).then((opened) => {
    // チャットのタブは、サイドバーとの連動で足し直されないよう「表示だけ消した」ことにする（種類の popout の dismiss。チャットのパネルに戻せば、また出る）
    if (opened) closeTab(panel, tabKey, { dismiss: target.dismiss === true, keep: true });
  });
}

// タブを別ウィンドウで開くキー（panel.popOutTab。既定はない）: ピントのある欄（⌘W と同じ tabKeysPanelKey）の、ピントのあるペインで見ているタブを、
// タブの右クリックの「別ウィンドウで開く」と同じに開く。開けないタブ・欄が閉じている・ダイアログやメニューが開いている間は何もしない（false）
export function popOutFocusedTab(): boolean {
  const panel = tabKeysTarget();
  if (panel === undefined) return false;
  const state = panelStateOf(panel);
  const tab = state.open ? focusedTabOf(state) : undefined;
  if (!tab || !canPopOut(tab, panel)) return false;
  popOutTab(panel, tab.key);
  return true;
}
