// タスク関連ウィンドウのタブを 1 つだけ外に出したウィンドウ。どの種類のタブも同じ道で出し、同じ道で戻す。
// 移す順番: 引き継げない書きかけだけを聞く → 頼みを送ってウィンドウを開く → 受け取ったと返る → 元のタブを後始末なしで閉じる。途中でだめなら、元のタブが残る
import { confirmLeave } from "@/foundation/ui/document/leaveLocal";
import { flushDrafts, unsavedEntries, type UnsavedEntry } from "@/foundation/ui/document/unsaved";
import { setShowing } from "@/foundation/ui/lib/desktopApp";
import { openPopout } from "@/foundation/ui/navigation/popout";
import { closeSelf } from "@/foundation/ui/navigation/popoutDock";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { closeTab, kindOf, openTab, panelKey, panelStateOf, showTab, subscribePanels, windowScope, type PanelTab, type WindowScope } from "@/features/panel/ui";
import { storage } from "@/features/tasks/ui/storage";
import { relatedTabTitle } from "./relatedModel";
import { sendRequest, tabWindowAddress, type TabWindowPlace } from "./relatedRequests";
import { askRelatedWindow, placeOfPanel, startTaskPanel } from "./relatedWindow";
import type { TaskPlace } from "./taskItem";
import { showingKeyOf } from "./taskItemKinds";

/** 欄の範囲（タスク関連ウィンドウの範囲とは頭が違うので、互いの欄を自分のものと取り違えない） */
export const tabWindowScope = ({ projectId, number, id }: TabWindowPlace): WindowScope => windowScope(projectId, `tasktab-${number}-${id}`);

export const tabWindowPanel = (place: TabWindowPlace): string => panelKey("task", tabWindowScope(place));

const tabIn = (panel: string, key: string): PanelTab | undefined => panelStateOf(panel).tabs.find((t) => t.key === key);

/** まだ保存していない文の見分け（移している間に書き足しがあったかを見る） */
const stampsOf = (inTab: (e: UnsavedEntry) => boolean): string =>
  JSON.stringify(unsavedEntries().flatMap((e) => (inTab(e) && e.dirty() ? [[e.key, e.step, e.stamp()]] : [])));

/** タブを、send の先へ移す。確かめでやめた・開けなかった・移している間に書き足したときは、元のタブが残る */
export async function moveTabOut(panel: string, key: string, send: (tab: PanelTab) => Promise<boolean>): Promise<void> {
  const asked = tabIn(panel, key);
  if (!asked) return;
  flushDrafts();
  const inTab = kindOf(asked).unsavedIn?.(asked, panel) ?? (() => false);
  // 控えに残る書きかけは、移した先が控えから戻すので聞かない
  if (!(await confirmLeave((e) => inTab(e) && !e.kept(), { action: "タブを別のウィンドウへ移します。" }))) return;
  // 聞いている間に閉じた・中身が変わったかもしれないので、いまのタブを渡す
  const tab = tabIn(panel, key);
  if (!tab) return;
  const before = stampsOf(inTab);
  if (!(await send(tab))) return;
  // 移した先は、渡したときの控えを読んでいる。そのあとの書き足しを消さないよう、元のタブも残す
  if (stampsOf(inTab) === before) closeTab(panel, key, { dismiss: false, keep: true });
}

/** 外に出せる欄か（タスク関連ウィンドウだけ。外に出したタブのウィンドウからは、もう出さない） */
export const canMoveOut = (panel: string): boolean => placeOfPanel(panel) !== null;

/** タスク関連ウィンドウのタブを、それだけのウィンドウに出す（at は離した所） */
export async function moveOut(tab: PanelTab, panel: string, at: { x: number; y: number } | null): Promise<void> {
  const place = placeOfPanel(panel);
  if (!place) return;
  await moveTabOut(panel, tab.key, async (now) => {
    const target = { ...place, id: crypto.randomUUID() };
    const sent = sendRequest(tabWindowAddress(target), { tab: now });
    if (!(await openPopout({ kind: "taskRelatedTab", ...target }, relatedTabTitle(place.number, kindOf(now).label(now)), at))) {
      sent.settle();
      return false;
    }
    await sent.taken;
    return true;
  });
}

const moveToRelated = (place: TaskPlace, panel: string, key: string): Promise<void> => moveTabOut(panel, key, (tab) => askRelatedWindow(place, null, { tab }));

/** 「タスク関連ウィンドウに戻す」（タブがなくなると、このウィンドウは閉じる） */
export function returnToRelated(place: TabWindowPlace): void {
  const panel = tabWindowPanel(place);
  const [tab] = panelStateOf(panel).tabs;
  if (!tab) return closeSelf();
  void moveToRelated(place, panel, tab.key);
}

/**
 * 外に出したタブのウィンドウを始める: 渡されたタブ（読み込み直したときは覚えたタブ）を 1 つだけ持ち、見せているものをメインプロセスに届ける。
 * 中のページが開いた 2 つ目のタブはタスク関連ウィンドウへ渡し、タブがなくなったら閉じる。やめるときは返り値を呼ぶ
 */
export function startRelatedTabWindow(place: TabWindowPlace): () => void {
  const panel = tabWindowPanel(place);
  const saved = readSetting(storage.settings.relatedWindowTab);
  /** このウィンドウのタブ（名前が変わるとキーも変わる） */
  let own: string | null = null;
  const handed = new Set<string>();
  const off = subscribePanels(() => {
    const { tabs } = panelStateOf(panel);
    const mine = tabs.find((t) => t.key === own) ?? tabs[0];
    if (!mine) {
      if (own !== null) closeSelf();
      return;
    }
    own = mine.key;
    setShowing(showingKeyOf(place, mine));
    writeSetting(storage.settings.relatedWindowTab, mine);
    for (const { key } of tabs) {
      if (key === own || handed.has(key)) continue;
      // 渡せなかったら、ここに残す（変わるたびに渡し直すと、ウィンドウが何度も前に出る）
      handed.add(key);
      showTab(panel, own);
      void moveToRelated(place, panel, key);
    }
  });
  const stop = startTaskPanel(panel, tabWindowScope(place), tabWindowAddress(place), place.projectId);
  if (saved) openTab(panel, saved as PanelTab);
  return () => {
    off();
    setShowing(null);
    stop();
  };
}
