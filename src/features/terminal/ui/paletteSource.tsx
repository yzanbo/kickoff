// ⌘K の「ターミナル」の節: このウィンドウのプロジェクト（本体はツールバーのプロジェクト）の開いているターミナル（このウィンドウの下のパネルのタブと、ターミナルの別ウィンドウ）と、
// 最近開いたもの（⌘K で開いたもの。もう閉じたターミナルは出さない）。登録は ./paletteSources.ts。
// ↵ はそのターミナルのある所で前に出し（下のパネルはその欄の画面へ移って開き、そのタブへ。別ウィンドウはそのウィンドウを前に出す）、
// ⌘↵ は下のパネルのタブを新しいウィンドウへ移す（タブの右クリックの「別ウィンドウで開く」と同じ。もう別ウィンドウにあれば ↵ と同じ）
import { useSyncExternalStore } from "react";
import { SquareTerminal } from "lucide-react";
import type { Project } from "@shared/projects/types";
import { canPopout } from "@/foundation/ui/navigation/popout";
import { focusWindow, useOpenPopouts } from "@/foundation/ui/navigation/openPopouts";
import { navigate } from "@/foundation/ui/navigation/router";
import { allPanels, closeTab, isPanelMounted, ownsPanel, panelScreen, parsePanelKey, popOutTab, setPanelOpen, showTab, subscribePanels, terminalTitle, type TerminalTarget } from "@/features/panel/ui";
import { useRecentOf, type PaletteItem, type PaletteSection } from "@/features/palette/ui";
import { ProjectMark, useProjects, useWindowProject } from "@/features/projects/ui";
import { isDesktopApp } from "./native";
import { folderTail, terminalRecentRef, terminalsOf, type BottomTerminals, type PlacedTerminal, type ShownTerminal, type TerminalWindow } from "./terminalPaletteModel";

const EMPTY: PaletteSection = { items: [] };
const noSubscribe = () => () => {};

/** タブ・別ウィンドウの行き先から、⌘K に出す値 */
const shownTerminal = (t: { key: string } & TerminalTarget): ShownTerminal => ({ key: t.key, projectId: t.projectId, title: terminalTitle(t), cwd: t.cwd, ...(t.command ? { command: t.command } : {}) });

/** このウィンドウが持つ下のパネルの欄のターミナル（JSON。描画で読む値を購読した snapshot から作るため） */
const bottomSnapshot = (): string =>
  JSON.stringify(
    [...allPanels()].flatMap(([panel, state]): BottomTerminals[] =>
      parsePanelKey(panel)?.surface === "bottom" && ownsPanel(panel) ? [{ panel, terminals: state.tabs.flatMap((t) => (t.kind === "terminal" ? [shownTerminal(t)] : [])) }] : [],
    ),
  );

/** このウィンドウの下のパネルのターミナル（on の間だけ読み、欄が変わったら描き直す） */
function useBottomTerminals(on: boolean): readonly BottomTerminals[] {
  const snapshot = useSyncExternalStore(on ? subscribePanels : noSubscribe, () => (on ? bottomSnapshot() : "[]"));
  return JSON.parse(snapshot) as BottomTerminals[];
}

/** ターミナルの別ウィンドウ（開いているもの） */
function useTerminalWindows(): TerminalWindow[] {
  return useOpenPopouts().flatMap(({ id, route }) => (route.kind === "terminal" ? [{ window: id, terminal: shownTerminal(route) }] : []));
}

/** ↵: ターミナルのある所で前に出す（下のパネルは、画面に出ていなければその欄の画面へ移ってから） */
function revealTerminal({ terminal, place }: PlacedTerminal): void {
  if (place.kind === "window") {
    focusWindow(place.window);
    return;
  }
  const screen = isPanelMounted(place.panel) ? undefined : panelScreen(place.panel);
  if (screen) navigate(screen);
  setPanelOpen(place.panel, true);
  showTab(place.panel, terminal.key);
}

/** ターミナルの 1 行（名前はタブの名前。右にある所とフォルダ（決まったコマンドのタブはそのコマンド）） */
function terminalRow(project: Project, placed: PlacedTerminal, recent: boolean): PaletteItem {
  const { terminal, place } = placed;
  return {
    key: `terminal:${terminal.key}`,
    label: terminal.title,
    text: terminal.title,
    hint: [place.kind === "bottom" ? "下のパネル" : "別ウィンドウ", terminal.command ?? folderTail(terminal.cwd)].join(" · "),
    extras: [terminal.cwd],
    icon: <SquareTerminal size={15} aria-hidden />,
    recent: terminalRecentRef(project.id, terminal.key),
    run: () => revealTerminal(placed),
    ...(place.kind === "bottom" && canPopout() ? { openInWindow: () => popOutTab({ key: place.panel, closeTab: (k, opts) => closeTab(place.panel, k, opts) }, terminal.key) } : {}),
    ...(recent ? { recentOnly: true, hintMark: <ProjectMark project={project} /> } : {}),
  };
}

/** ⌘K の「ターミナル」の節（enabled の間だけ読む。ターミナルはこの Mac のアプリの中だけ） */
export function useTerminalSection(enabled: boolean): PaletteSection {
  const on = enabled && isDesktopApp();
  const { projectsById } = useProjects();
  const windowProjectId = useWindowProject();
  const windowProject = windowProjectId === undefined ? undefined : projectsById.get(windowProjectId);
  const recents = useRecentOf("terminal");
  const bottoms = useBottomTerminals(on);
  const windows = useTerminalWindows();
  if (!on) return EMPTY;
  const items = windowProject ? terminalsOf(windowProject.id, bottoms, windows).map((placed) => terminalRow(windowProject, placed, false)) : [];
  const recentRows = recents.flatMap((e) => {
    const project = e.projectId === null ? undefined : projectsById.get(e.projectId);
    const placed = project ? terminalsOf(project.id, bottoms, windows).find((p) => p.terminal.key === e.id) : undefined;
    return project && placed ? [terminalRow(project, placed, true)] : [];
  });
  return { items: [...items, ...recentRows] };
}
