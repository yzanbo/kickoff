// ⌘K が、ほかのウィンドウにあるブラウザのタブも探して、そのウィンドウで前に出す・別ウィンドウへ移すための、ウィンドウ間の知らせ。
// ブラウザの別ウィンドウは、タブが変わるたびと聞かれたときに自分のタブを知らせ、閉じるときは空で知らせる。どのウィンドウも届いたものを写しとして持つ
// （知らせは送ったウィンドウには届かないので、ブラウザの別ウィンドウは自分のタブも写しに入れる。その別ウィンドウの ⌘K にも自分のタブを出すため）。
// ツールパネルのタブは知らせない（持ち主のウィンドウ = メインかツールパネルの別ウィンドウが保存するのを読む。panel/browserSession.ts）
import { useEffect } from "react";
import { createCell, useCell } from "@/foundation/ui/store";
import { onWindowMessage, postWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { parsePopout, popoutPath } from "@/foundation/ui/navigation/popout";
import { useOpenPopouts, windowIsOpen } from "@/foundation/ui/navigation/openPopouts";
import { MAIN_WINDOW_ID, thisWindowId } from "@/foundation/ui/navigation/windowId";
import { useWindowEvent } from "@/foundation/ui/hooks/useWindowEvent";
import type { AppHost } from "@/foundation/ui/shell/points";
import { canPopOut, declaredWindowPanel, isSidePanel, ownsPanel, panelStateOf, peekPanel, popOutTab, projectOfPanel, showTab, sidePanelsHandedOut, subscribePanels, tabWindowPanel, type PanelTab } from "@/features/panel/ui";
import type { BrowserWindowTabs, SharedBrowserTab } from "./browserPaletteModel";

type BrowserTab = Extract<PanelTab, { kind: "browser" }>;

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** ブラウザの別ウィンドウのタブ（開いた・タブが変わった・聞かれたとき。閉じるときは tabs を空で） */
    browserWindowTabs: BrowserWindowTabs;
    /** ブラウザの別ウィンドウに、タブを知らせ直すよう頼む（開いたウィンドウが、前から開いている分を集める） */
    browserWindowTabsAsk: null;
    /** window のウィンドウで、その欄のそのタブを前に出す（popOut なら別ウィンドウへ移す） */
    browserTabAct: { window: string; panel: string; key: string; popOut: boolean };
  }
}

const NONE: readonly BrowserWindowTabs[] = [];

/** 知らせる形（いま表示しているページ。空のページのタブは開いたときの URL） */
export const sharedTab = (t: BrowserTab): SharedBrowserTab => ({ key: t.key, url: t.current ?? t.url, title: t.title });

/** ブラウザの別ウィンドウのタブ（ほかのウィンドウから届いたものと、このウィンドウ自身のもの。ウィンドウの ID ごと） */
const known = createCell<ReadonlyMap<string, BrowserWindowTabs>>(new Map());

function receive(tabs: BrowserWindowTabs): void {
  known.set((m) => {
    const next = new Map(m);
    if (tabs.tabs.length === 0) next.delete(tabs.window);
    else next.set(tabs.window, tabs);
    return next;
  });
}

/** このウィンドウがブラウザの別ウィンドウか、左に一覧を並べた別ウィンドウ（タスク関連ウィンドウ）なら、その欄（ほかのウィンドウは null） */
function ownWindowPanel(): string | null {
  const route = parsePopout(thisWindowId());
  return route?.kind === "browser" ? tabWindowPanel(route, "win") : declaredWindowPanel();
}

/** このウィンドウ（ブラウザの別ウィンドウ）のタブ */
function windowTabsOf(panel: string): BrowserWindowTabs {
  const tabs = (peekPanel(panel)?.tabs ?? []).flatMap((t) => (t.kind === "browser" ? [sharedTab(t)] : []));
  return { window: thisWindowId(), panel, projectId: projectOfPanel(panel), tabs };
}

/**
 * このウィンドウが持つ欄のそのタブを前に出す（popOut なら、タブの右クリックの「別ウィンドウで開く」と同じに新しいウィンドウへ移す）。
 * 持っていなければ何もしない（false）。ツールパネルの欄は、まだ描いていないプロジェクトの分も保存から読み戻す
 */
function actOnOwnedTab(panel: string, key: string, popOut: boolean): boolean {
  if (!ownsPanel(panel)) return false;
  const state = isSidePanel(panel) ? panelStateOf(panel) : peekPanel(panel);
  if (!state?.tabs.some((t) => t.key === key)) return false;
  // タブがあるのは確かめたので、showTab だけで欄も開く
  if (popOut && canPopOut(state.tabs.find((t) => t.key === key), panel)) popOutTab(panel, key);
  else showTab(panel, key);
  return true;
}

/** そのタブを、それを持つウィンドウ（window）で前に出す・別ウィンドウへ移す（ほかのウィンドウなら知らせで頼む） */
export function actOnBrowserTab(window: string, panel: string, key: string, popOut: boolean): void {
  if (window === thisWindowId()) actOnOwnedTab(panel, key, popOut);
  else postWindowMessage("browserTabAct", { window, panel, key, popOut });
}

/** ツールパネルのタブを持つウィンドウ（ツールパネルを別ウィンドウへ移していれば、そのウィンドウ） */
export function sidePanelWindow(): string {
  const side = popoutPath({ kind: "side" });
  return sidePanelsHandedOut() || windowIsOpen(side) ? side : MAIN_WINDOW_ID;
}

/** ブラウザの別ウィンドウのタブ（いま開いているウィンドウのものだけ。落ちたウィンドウの古い写しは出さない。on の間だけ読む） */
export function useBrowserWindowTabs(on: boolean): readonly BrowserWindowTabs[] {
  const all = useCell(known);
  const open = useOpenPopouts();
  if (!on) return NONE;
  const ids = new Set(open.map((p) => p.id));
  return [...all.values()].filter((w) => ids.has(w.window));
}

/** どのウィンドウも: 届いたタブを覚え、頼まれたタブを前に出す・移す。ブラウザの別ウィンドウ: 自分のタブを知らせる（変わったときだけ） */
function useBrowserWindowTabsBridge() {
  useEffect(() => {
    let last = "";
    const publish = (force: boolean) => {
      // 欄が決まるのは中身を描いたあとのこともあるので、そのたびに見る
      const panel = ownWindowPanel();
      if (panel === null) return;
      const tabs = windowTabsOf(panel);
      const text = JSON.stringify(tabs);
      if (!force && text === last) return;
      last = text;
      receive(tabs);
      postWindowMessage("browserWindowTabs", tabs);
    };
    const offs = [
      onWindowMessage("browserWindowTabs", receive),
      onWindowMessage("browserWindowTabsAsk", () => publish(true)),
      onWindowMessage("browserTabAct", (m) => void (m.window === thisWindowId() && actOnOwnedTab(m.panel, m.key, m.popOut))),
      subscribePanels(() => publish(false)),
    ];
    publish(true);
    postWindowMessage("browserWindowTabsAsk", null);
    return () => offs.forEach((off) => off());
  }, []);
  // 閉じるときは空で知らせる（ほかのウィンドウの写しから消す。落ちたときは、読む側が開いているウィンドウで絞る）
  useWindowEvent("pagehide", () => {
    const panel = ownWindowPanel();
    if (panel !== null) postWindowMessage("browserWindowTabs", { ...windowTabsOf(panel), tabs: [] });
  });
}

export const browserWindowTabsHost: AppHost = { id: "browser.windowTabs", windows: "both", useEffect: useBrowserWindowTabsBridge };
