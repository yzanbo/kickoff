// タブを閉じる: × と ⌘W が通る閉じ方・閉じてよいかを聞く・欄の種類をまたいで閉じる（子チャットを親から外したときに、どのチャットの右の欄からもそのタブを閉じるなど）
import type { PanelTab } from "@/features/panel/ui/panelTypes";
import { focusedPane, isHomePane, isTabVisible } from "@/features/panel/ui/layout/paneTree";
import { requestWindowClose } from "@/foundation/ui/lib/desktopApp";
import { overlayOpen } from "@/foundation/ui/lib/overlays";
import { isTablessPopout } from "@/foundation/ui/navigation/popout";
import { isWindowPanel, tabKeysPanelKey } from "@/features/panel/ui/panelHost";
import { parsePanelKey, type PanelSurface } from "@/features/panel/ui/surface";
import type { TabBase } from "@/features/panel/ui/kind";
import { closeTab, returnToHome } from "./actions";
import { rememberClosedTab } from "./closedTabs";
import { focusedTabOf, isLinkedTab } from "./panelState";
import { allPanels, dispatchPanel, kindOf, panelStateOf, surfaceOf } from "./panelStore";

/**
 * タブを閉じてよいか（種類の confirmClose。保存していない書きかけのあるファイル・ノートは保存するかを聞く。ほかの種類はそのまま true）。
 * タブの ×・右クリックの「タブを閉じる」・ペインを閉じるで同じに聞く（どれかで書きかけを黙って捨てない）
 */
export const confirmTabClose = (panel: string, tab: TabBase): Promise<boolean> => kindOf(tab).confirmClose?.(tab, panel) ?? Promise.resolve(true);

/** 何枚かのタブを閉じてよいか（順に聞き、どれかでやめたら false） */
export async function confirmTabsClose(panel: string, tabs: readonly TabBase[]): Promise<boolean> {
  for (const tab of tabs) if (!(await confirmTabClose(panel, tab))) return false;
  return true;
}

/** その種類の欄（surface。どの範囲のものも）から、match に合うタブを閉じる。wasVisible: 閉じたタブのどれかが表に出ていたか */
export function closeTabsWhere(surface: PanelSurface, match: (tab: PanelTab) => boolean): { wasVisible: boolean } {
  let wasVisible = false;
  for (const [key, state] of [...allPanels()]) {
    if (!key.startsWith(`${surface}:`)) continue;
    const tabs = state.tabs.filter(match);
    if (tabs.length === 0) continue;
    if (tabs.some((t) => isTabVisible(state.layout, t.key))) wasVisible = true;
    dispatchPanel(key, { type: "close", keys: tabs.map((t) => t.key), dismiss: false });
  }
  return { wasVisible };
}

/** 分けたペイン（一覧のペインでない）の、サイドバーと連動したチャットのタブか（× で閉じずに一覧のペインへ戻す） */
export function returnsHome(panel: string, tabKey: string, home: boolean): boolean {
  const surface = parsePanelKey(panel)?.surface;
  return !home && isLinkedTab(panelStateOf(panel), tabKey, surface && surfaceOf(surface));
}

/**
 * タブの × と同じに閉じる（× と ⌘W の「タブを閉じる」が同じに聞く）: 分けたペインの連動したチャットは聞かずに一覧のペインへ戻し、
 * 種類の close があれば任せ（チャットは閉じ方を聞く）、なければ閉じてよいか（書きかけ）を聞いてから閉じる。home: 一覧のペインのタブか
 */
export function closeTabAsButton(panel: string, tab: PanelTab, home: boolean): void {
  if (returnsHome(panel, tab.key, home)) return returnToHome(panel, tab.key);
  const spec = kindOf(tab);
  if (spec.close) return spec.close(tab, { panel, close: (opts) => closeAndRemember(panel, tab, opts) });
  confirmAndClose(panel, tab);
}

/** 閉じてよいか（書きかけ）を聞いてから閉じ、⇧⌘T で開き直せるよう覚える（×・⌘W と右クリックの「タブを閉じる」で同じに閉じる） */
export function confirmAndClose(panel: string, tab: PanelTab): void {
  void confirmTabClose(panel, tab).then((ok) => ok && closeAndRemember(panel, tab));
}

/** 利用者が閉じたタブを閉じる（⇧⌘T で開き直せるよう覚える。dismiss: false = アーカイブ・削除のあとは覚えない） */
function closeAndRemember(panel: string, tab: PanelTab, opts: { dismiss?: boolean } = {}): void {
  if (opts.dismiss !== false) rememberClosedTab(panel, tab);
  closeTab(panel, tab.key, opts);
}

/**
 * ⌘W: ピントのある欄（いちばん内側。tabKeysPanelKey）の、ピントのあるペインで見ているタブを × と同じに閉じる。閉じにかかったら true。
 * ピントが欄の外なら、タブのない別ウィンドウ（子チャット・ファイルなど）だけ ✕ と同じにウィンドウを閉じる（閉じ方を聞く種類は聞く。本体のウィンドウは閉じない）。
 * タブが 1 つもなければ、ウィンドウの中身そのものの欄（declareWindowPanel）だけウィンドウを閉じる。
 * ダイアログ・メニューが開いている・欄が閉じている・ペインにタブがないときは何もしない（false）
 */
export function closeFocusedTabOrWindow(): boolean {
  if (overlayOpen()) return false;
  const panel = tabKeysPanelKey();
  if (panel === undefined) {
    if (!isTablessPopout()) return false;
    requestWindowClose();
    return true;
  }
  const state = panelStateOf(panel);
  const tab = focusedTabOf(state);
  if (state.tabs.length === 0 && isWindowPanel(panel)) {
    requestWindowClose();
    return true;
  }
  if (!state.open || !tab) return false;
  closeTabAsButton(panel, tab, isHomePane(state.layout, focusedPane(state.layout).id));
  return true;
}
