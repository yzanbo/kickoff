// ⌘K の「ブラウザのタブ」の節の計算（行の名前・アドレス・タブのある所・最近開いたものの形）。描くのは ./paletteSource.tsx
import { uniqueBy } from "@shared/foundation/record";
import type { RecentRef } from "@/features/palette/ui";

/** ウィンドウをまたいで知らせるタブ 1 つ（ウィンドウをまたげる値だけ。url はいま表示しているページ） */
export interface SharedBrowserTab {
  key: string;
  url: string;
  title: string;
}

/** ブラウザの別ウィンドウ 1 つのタブ */
export interface BrowserWindowTabs {
  /** そのウィンドウの ID（thisWindowId。前に出す・頼むときの宛先） */
  window: string;
  /** そのウィンドウの欄 */
  panel: string;
  /** どのプロジェクトのタブか（プロジェクトのツールパネルから移したものでなければ null） */
  projectId: number | null;
  tabs: SharedBrowserTab[];
}

/** タブのある所（ツールパネル = そのプロジェクトのツールパネル。別ウィンドウ = そのウィンドウの ID と欄） */
export type BrowserTabPlace = { kind: "side" } | { kind: "window"; window: string; panel: string };

/** ある所の分かったタブ */
export interface PlacedBrowserTab {
  tab: SharedBrowserTab;
  place: BrowserTabPlace;
}

/** 最近開いたものの形（タブのキーはウィンドウを移っても変わらない） */
export const browserTabRecentRef = (projectId: number, key: string): RecentRef => ({ kind: "browserTab", id: key, projectId });

/** 空のページ（新しいタブ） */
const isBlank = (url: string): boolean => url === "" || url === "about:blank";

/** 行に出すアドレス（ホストとパス。https:// と最後の / は省く。空のページは空。URL として読めなければそのまま） */
export function tabAddress(url: string): string {
  if (isBlank(url)) return "";
  try {
    const u = new URL(url);
    return `${u.host}${u.pathname}${u.search}`.replace(/\/$/, "") || url;
  } catch {
    return url;
  }
}

/** 行の名前（ページの題名。なければホスト、空のページは「新しいタブ」。タブの列と同じ） */
export function tabTitleOf(tab: SharedBrowserTab): string {
  if (tab.title) return tab.title;
  if (isBlank(tab.url)) return "新しいタブ";
  try {
    return new URL(tab.url).host || tab.url;
  } catch {
    return tab.url;
  }
}

/**
 * そのプロジェクトのブラウザのタブ（ツールパネルのタブ、そのあとにブラウザの別ウィンドウのタブ）。
 * 別ウィンドウへ移している途中で同じタブが 2 か所に見えたら、先に見つけたほうだけ
 */
export function browserTabsOf(projectId: number, sideTabs: ReadonlyMap<number, readonly SharedBrowserTab[]>, windows: readonly BrowserWindowTabs[]): PlacedBrowserTab[] {
  const placed: PlacedBrowserTab[] = [
    ...(sideTabs.get(projectId) ?? []).map((tab): PlacedBrowserTab => ({ tab, place: { kind: "side" } })),
    ...windows.filter((w) => w.projectId === projectId).flatMap((w) => w.tabs.map((tab): PlacedBrowserTab => ({ tab, place: { kind: "window", window: w.window, panel: w.panel } }))),
  ];
  return uniqueBy(placed, (p) => p.tab.key);
}
