// ⌘K の「ブラウザのタブ」の節: このウィンドウのプロジェクト（本体はツールバーのプロジェクト）のブラウザのタブ（ツールパネルのタブと、ブラウザの別ウィンドウのタブ）と、
// 最近開いたもの（⌘K・AI の browser_open で開いたもの。もう閉じたタブは出さない）。登録は ./paletteSources.ts。
// ↵ はそのタブのある所で前に出し（ツールパネルはツールバーのアイコンと同じ所に開いてそのタブへ、別ウィンドウはそのウィンドウを前に出してそのタブへ）、
// ⌘↵ はそのタブを新しいウィンドウへ移す（タブの右クリックの「別ウィンドウで開く」と同じ）
import { Globe } from "lucide-react";
import type { Project } from "@shared/projects/types";
import { canPopout } from "@/foundation/ui/navigation/popout";
import { focusWindow } from "@/foundation/ui/navigation/openPopouts";
import { panelKey } from "@/features/panel/ui";
import { useRecentOf, type PaletteItem, type PaletteSection } from "@/features/palette/ui";
import { openViewFromPalette, ProjectMark, useProjects, useWindowProject } from "@/features/projects/ui";
import { useSavedSideTabs } from "./panel/browserSession";
import { browserTabRecentRef, browserTabsOf, tabAddress, tabTitleOf, type PlacedBrowserTab, type SharedBrowserTab } from "./browserPaletteModel";
import { actOnBrowserTab, sharedTab, sidePanelWindow, useBrowserWindowTabs } from "./windowTabs";
import { browserView } from "./projectViews";

const EMPTY: PaletteSection = { items: [] };
const NO_IDS: readonly number[] = [];

/** ↵: タブのある所で前に出す */
function revealTab(projectId: number, { tab, place }: PlacedBrowserTab): void {
  if (place.kind === "side") return openViewFromPalette(projectId, browserView.id, { kind: "browserTab", key: tab.key });
  actOnBrowserTab(place.window, place.panel, tab.key, false);
  focusWindow(place.window);
}

/** ⌘↵: そのタブを新しいウィンドウへ移す（タブを持つウィンドウに頼む） */
function popOutPlacedTab(projectId: number, { tab, place }: PlacedBrowserTab): void {
  if (place.kind === "side") actOnBrowserTab(sidePanelWindow(), panelKey("side", projectId), tab.key, true);
  else actOnBrowserTab(place.window, place.panel, tab.key, true);
}

/** タブの 1 行（名前はページの題名。アドレスでも当てる。右にタブのある所とアドレス） */
function tabRow(project: Project, placed: PlacedBrowserTab, recent: boolean): PaletteItem {
  const { tab, place } = placed;
  const title = tabTitleOf(tab);
  const address = tabAddress(tab.url);
  return {
    key: `browserTab:${tab.key}`,
    label: title,
    text: title,
    ...(address ? { aliases: [address] } : {}),
    hint: [place.kind === "side" ? "ツールパネル" : "別ウィンドウ", address].filter(Boolean).join(" · "),
    icon: <Globe size={15} aria-hidden />,
    recent: browserTabRecentRef(project.id, tab.key),
    run: () => revealTab(project.id, placed),
    ...(canPopout() ? { openInWindow: () => popOutPlacedTab(project.id, placed) } : {}),
    ...(recent ? { recentOnly: true, hintMark: <ProjectMark project={project} /> } : {}),
  };
}

/** ⌘K の「ブラウザのタブ」の節（enabled の間だけ、このウィンドウのプロジェクトと、最近開いたタブのプロジェクトのタブを読む） */
export function useBrowserTabSection(enabled: boolean): PaletteSection {
  const { projectsById } = useProjects();
  const windowProjectId = useWindowProject();
  const windowProject = windowProjectId === undefined ? undefined : projectsById.get(windowProjectId);
  const recents = useRecentOf("browserTab");
  const ids = enabled ? [...new Set([...(windowProject ? [windowProject.id] : []), ...recents.flatMap((e) => (e.projectId !== null && projectsById.has(e.projectId) ? [e.projectId] : []))])] : NO_IDS;
  const saved = useSavedSideTabs(ids);
  const windows = useBrowserWindowTabs(enabled);
  if (!enabled) return EMPTY;
  const sideTabs = new Map<number, readonly SharedBrowserTab[]>([...saved].map(([id, tabs]) => [id, tabs.map(sharedTab)]));
  const items = windowProject ? browserTabsOf(windowProject.id, sideTabs, windows).map((placed) => tabRow(windowProject, placed, false)) : [];
  const recentRows = recents.flatMap((e) => {
    const project = e.projectId === null ? undefined : projectsById.get(e.projectId);
    const placed = project ? browserTabsOf(project.id, sideTabs, windows).find((p) => p.tab.key === e.id) : undefined;
    return project && placed ? [tabRow(project, placed, true)] : [];
  });
  return { items: [...items, ...recentRows] };
}
