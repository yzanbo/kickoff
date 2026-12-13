// ⌘K の画面の行と、画面の中のものの行が使う、ツールバーと同じ決まり（ツールバーのプロジェクト・見えている並び・いまキーを押すと閉じる画面・開き方・
// 新しいウィンドウ）。ツールバー（ToolBar）と同じ保存の値・欄の状態を読み、同じ計算（./toolBarViewsModel.ts）に渡す。⌘K からはいつも開く（開いている画面を閉じない）
import { useState, useSyncExternalStore } from "react";
import type { PaneButtonAction } from "@shared/foundation/paneButton";
import type { Project } from "@shared/projects/types";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { canPopout } from "@/foundation/ui/navigation/popout";
import { routeProjectId, useRoute } from "@/foundation/ui/navigation/router";
import { useWindowPlace } from "@/foundation/ui/navigation/windowPlace";
import { readSetting } from "@/foundation/ui/storage";
import { canPopOut, closeTab, focusedPane, panelKey, panelStateOf, popOutTab, sidePanelsHandedOut, subscribePanels, usePanelOpen } from "@/features/panel/ui";
import { useExistingProject, useFallbackProject, useIsCommonProject } from "@/features/projects/ui/currentProject";
import { availableProjectViews, projectViewOf, toolBarOrderGroups } from "@/features/projects/ui/projectViews";
import { storage } from "@/features/projects/ui/storage";
import { useProjects } from "@/features/projects/ui/stores/projects";
import { applyTabOrder } from "./toolBarOrder";
import { toolBarGroupsOf, toolBarOpening, toolBarViewOrder } from "./toolBarViewsModel";
import { useToolView } from "./toolView";
import { inToolPanelWindow, openToolView } from "./toolViewOpenRequests";
import { canOpenViewWindow, openViewWindow } from "./viewWindow";
import type { ToolViewOpenRequest } from "./toolViewRequest";

/**
 * ツールバーのプロジェクト（App と同じ決め方: URL のプロジェクト。もうない・URL にないときはサイドバーで最後に選んでいたもの。なければ undefined）。
 * 別ウィンドウでは、本体のツールバーのプロジェクト（URL は別ウィンドウの行き先なので、サイドバーで最後に選んでいたもの）
 */
export function useToolBarProject(): number | undefined {
  const existing = useExistingProject(routeProjectId(useRoute()));
  const fallback = useFallbackProject();
  return existing ?? fallback;
}

/**
 * ⌘K が探すプロジェクトの ID: 別ウィンドウはその中身のプロジェクト（宣言した所。もうないものは除く）、本体・中身にプロジェクトのない別ウィンドウはツールバーのプロジェクト
 */
export function useWindowProjectId(): number | undefined {
  const place = useWindowPlace();
  const declared = useExistingProject(place?.projectId ?? null);
  const toolBar = useToolBarProject();
  return declared ?? toolBar;
}

/** ⌘K が探すプロジェクト（useWindowProjectId のプロジェクト。ないとき・一覧が届く前は undefined） */
export function useWindowProject(): Project | undefined {
  const { projectsById } = useProjects();
  const id = useWindowProjectId();
  return id === undefined ? undefined : projectsById.get(id);
}

/** このウィンドウのツールバーのアイコンを押したときの開き方（ToolBar と同じ決まり。ツールパネルの別ウィンドウの中は、そのウィンドウのツールバーと同じ） */
const openingHere = (buttonAction: PaneButtonAction, held: boolean) => toolBarOpening({ inWindow: inToolPanelWindow(), held, buttonAction, canPopout: canPopout() });

/** ツールパネルの欄でいま見ているブラウザのタブ（新しいウィンドウへ移せるときだけ。ToolBar の ⌘クリックと同じく、移すのはこのタブ） */
function poppableTab(sideKey: string): string | null {
  const state = panelStateOf(sideKey);
  const active = focusedPane(state.layout).active;
  return active !== null && canPopOut(state.tabs.find((t) => t.key === active), sideKey) ? active : null;
}

/** プロジェクトがないとき（一覧が届く前・探す所がない）に hook が読む ID（どの保存の値・店の値も指さない。欄は読まない） */
export const NO_PROJECT_ID = -1;

/**
 * そのプロジェクトのツールバーの見えている並び（ToolBar が描く並び）と、いまキーを押すと閉じる画面（ToolBar の closesOnRepeat と同じ決まりで、
 * 本体の欄に開いている画面）・ブラウザのいま見ているタブ（新しいウィンドウへ移せるときだけ）
 */
export function useToolBarViews(projectId: number | undefined) {
  const common = useIsCommonProject(projectId ?? NO_PROJECT_ID);
  const [saved] = useSetting(storage.settings.tabOrder);
  const [buttonAction] = useSetting(storage.settings.sideButtonAction);
  const sideKey = projectId === undefined ? undefined : panelKey("side", projectId);
  const open = usePanelOpen(sideKey);
  const shown = useToolView(projectId ?? NO_PROJECT_ID);
  // 欄を別ウィンドウへ移しているか（⌘K を開いている間は変わらないので、開いたときに 1 回だけ読む。移している間は欄の状態が古いのでタブを移さない）
  const [held] = useState(sidePanelsHandedOut);
  const browserTab = useSyncExternalStore(subscribePanels, () => (sideKey === undefined || held ? null : poppableTab(sideKey)));
  if (projectId === undefined) return { order: [], closing: null, browserTab: null };
  const { own, toolBar } = toolBarGroupsOf(availableProjectViews("toolPanel", common), toolBarOrderGroups());
  const order = toolBarViewOrder(own, applyTabOrder(toolBar, saved));
  const closing = open && openingHere(buttonAction, held).closesOnRepeat ? shown : null;
  return { order, closing, browserTab };
}

/**
 * ⌘K から画面を開く（開いていても閉じない）。開く所はツールバーのアイコンを押したときと同じ（ツールパネル。欄を別ウィンドウへ移していればそのウィンドウ、
 * 既定の動きが別ウィンドウならツールパネルの別ウィンドウ）。ほかのプロジェクトの画面なら、先にそのプロジェクトのボードへ移る。本体の欄に開いたら、ピントをその画面へ移す。
 * request があれば、その画面でその 1 件を開く（作業場所のあるものは、開く所のツールパネルをその作業場所に切り替える）
 */
export function openViewFromPalette(projectId: number, view: string, request: ToolViewOpenRequest | null = null): void {
  const { opensWindow } = openingHere(readSetting(storage.settings.sideButtonAction), sidePanelsHandedOut());
  openToolView(projectId, view, request, { toWindow: opensWindow, focus: true });
}

/**
 * ⌘K の ⌘Enter・「別ウィンドウで開く」で画面を開く関数（開けない画面は undefined で、⌘Enter は Enter と同じ）。
 * ブラウザのほかは画面だけの新しいウィンドウ（画面ごとに 1 つで、もう開いていれば前に出す。request があればその 1 件を開く）、
 * ブラウザはいま見ているタブ browserTab をブラウザの別ウィンドウへ移す
 */
export function viewWindowOpener(
  project: Pick<Project, "id" | "name">,
  view: string,
  { browserTab = null, request = null }: { browserTab?: string | null; request?: ToolViewOpenRequest | null } = {},
): (() => void) | undefined {
  const def = projectViewOf(view);
  if (!def || !canPopout()) return undefined;
  if (canOpenViewWindow(def)) return () => openViewWindow(project, def, request);
  if (browserTab === null) return undefined;
  const sideKey = panelKey("side", project.id);
  return () => popOutTab({ key: sideKey, closeTab: (key, opts) => closeTab(sideKey, key, opts) }, browserTab);
}

/**
 * ⌘K の画面の中のものの行の開き方: ↵ はツールバーのアイコンと同じ所のツールパネル（openViewFromPalette）、⌘↵ は画面だけの別ウィンドウ
 * （viewWindowOpener。開けなければ undefined）。request があれば、どちらもその 1 件を開く
 */
export function viewRowOpeners(project: Pick<Project, "id" | "name">, view: string, request: ToolViewOpenRequest | null = null): { run: () => void; openInWindow: (() => void) | undefined } {
  return { run: () => openViewFromPalette(project.id, view, request), openInWindow: viewWindowOpener(project, view, { request }) };
}
