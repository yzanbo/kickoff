// 閉じたタブの履歴（⇧⌘T で開き直す）: ×・⌘W・タブの右クリックの「タブを閉じる」で閉じたタブを、閉じたときのペインと位置と一緒に覚える。
// このウィンドウの中だけで覚えて保存しない（ブラウザと同じ）。アーカイブ・削除・別ウィンドウへ移す・中身が消えて閉じたタブは覚えない
import type { PaletteTarget } from "@/foundation/ui/commands";
import { findPane, paneOfTab } from "@/features/panel/ui/layout/paneTree";
import { tabKeysTarget } from "@/features/panel/ui/panelHost";
import type { PanelTab } from "@/features/panel/ui/panelTypes";
import { moveTab, openTab } from "./actions";
import { kindOf, panelStateOf } from "./panelStore";

export interface ClosedTab {
  panel: string;
  tab: PanelTab;
  /** 閉じたときのペインと、その中の位置（そのペインがもうなければ、ピントのあるペインの最後に開く） */
  paneId: string | null;
  index: number;
}

/** 覚える数（ウィンドウごと。古いものから忘れる） */
const MAX_CLOSED_TABS = 25;
let closedTabs: ClosedTab[] = [];

/** 閉じるタブを覚える（閉じる前に呼ぶ。ペインと位置を読むため）。同じタブの前の覚えは消す */
export function rememberClosedTab(panel: string, tab: PanelTab): void {
  const pane = paneOfTab(panelStateOf(panel).layout, tab.key);
  const entry: ClosedTab = { panel, tab, paneId: pane?.id ?? null, index: pane ? pane.tabs.indexOf(tab.key) : -1 };
  closedTabs = [...closedTabs.filter((c) => c.panel !== panel || c.tab.key !== tab.key), entry].slice(-MAX_CLOSED_TABS);
}

/**
 * 欄 panel で最後に閉じた、開き直せるタブ（restore が今の形にしたもの）と、残りの履歴。
 * 開き直せない覚え（消したチャットなど）は、探す途中で捨てる（次に押したとき、その前に閉じたタブへ進む）
 */
export function takeClosedTab(
  history: readonly ClosedTab[],
  panel: string,
  restore: (tab: PanelTab) => PanelTab | null,
): { found: { entry: ClosedTab; tab: PanelTab } | null; rest: ClosedTab[] } {
  const rest = [...history];
  for (let i = rest.length - 1; i >= 0; i--) {
    if (rest[i].panel !== panel) continue;
    const [entry] = rest.splice(i, 1);
    const tab = restore(entry.tab);
    if (tab) return { found: { entry, tab }, rest };
  }
  return { found: null, rest };
}

/** 種類の restore で、いま開き直すタブにする */
function restoreOf(tab: PanelTab): PanelTab | null {
  const restore = kindOf(tab).restore;
  return restore ? restore(tab) : tab;
}

/** 欄 panel で開き直すタブにする（もう開き直したタブ（同じチャットを開いたなど）は飛ばす） */
const reopenableIn = (panel: string) => (tab: PanelTab) => (panelStateOf(panel).tabs.some((t) => t.key === tab.key) ? null : restoreOf(tab));

/**
 * ⌘K の「閉じたタブを開き直す」の相手: ⌘K を開く前にピントのあった欄（なければ最後に触った欄。⇧⌘T と同じ）で次に開き直すタブの名前と、
 * その欄で開き直す操作（履歴は読むだけ。開き直せるタブがなければ null で、⌘K に出さない）
 */
export function reopenTarget(): PaletteTarget | null {
  const panel = tabKeysTarget();
  const tab = panel === undefined ? null : (takeClosedTab(closedTabs, panel, reopenableIn(panel)).found?.tab ?? null);
  return panel === undefined || tab === null ? null : { name: kindOf(tab).label(tab), run: () => void reopenClosedTab(panel) };
}

/**
 * ⇧⌘T: ピントのある欄（⌘W と同じ tabKeysPanelKey。⌘K からは開く前の欄）で最後に閉じたタブを、閉じたときのペインの位置に開き直す。
 * ダイアログ・メニューが開いている・開き直せるタブがないときは何もしない（false）
 */
export function reopenClosedTab(panel = tabKeysTarget()): boolean {
  if (panel === undefined) return false;
  const { found, rest } = takeClosedTab(closedTabs, panel, reopenableIn(panel));
  closedTabs = rest;
  if (!found) return false;
  openTab(panel, found.tab);
  const { paneId, index } = found.entry;
  if (paneId !== null && index >= 0 && findPane(panelStateOf(panel).layout, paneId)) moveTab(panel, found.tab.key, paneId, index);
  return true;
}
