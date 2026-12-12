// ⌘K の画面の行が使う、ツールバーと同じ決まり（ツールバーのプロジェクト・見えている並び・いまキーを押すと閉じる画面・開き方・新しいウィンドウ）。
// ツールバー（ToolBar）と同じ保存の値・欄の状態を読み、⌘K からはいつも開く（開いている画面を閉じない）
import { useState, useSyncExternalStore } from "react";
import type { Project } from "@shared/projects/types";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { canPopout } from "@/foundation/ui/navigation/popout";
import { routeProjectId, useRoute } from "@/foundation/ui/navigation/router";
import { readSetting } from "@/foundation/ui/storage";
import { canPopOut, closeTab, focusedPane, panelKey, panelStateOf, popOutTab, sidePanelsHandedOut, subscribePanels, usePanelOpen } from "@/features/panel/ui";
import { useExistingProject, useFallbackProject, useIsCommonProject } from "@/features/projects/ui/currentProject";
import { availableProjectViews, projectViewOf, toolBarOrderGroups } from "@/features/projects/ui/projectViews";
import { storage } from "@/features/projects/ui/storage";
import { toolBarViewOrder } from "./toolBarViewsModel";
import { useToolView } from "./toolView";
import { inToolPanelWindow, openToolView } from "./toolViewOpenRequests";
import { canOpenViewWindow, openViewWindow } from "./viewWindow";
import type { ToolViewOpenRequest } from "./toolViewRequest";

/** ツールバーのプロジェクト（App と同じ決め方: URL のプロジェクト。もうない・URL にないときはサイドバーで最後に選んでいたもの。なければ undefined） */
export function useToolBarProject(): number | undefined {
  const existing = useExistingProject(routeProjectId(useRoute()));
  const fallback = useFallbackProject();
  return existing ?? fallback;
}

/** 右上のツールパネルのボタンの既定の動きが別ウィンドウか（ツールバーのアイコンも ⌘K も、ツールパネルの別ウィンドウに開く） */
const opensToolPanelWindow = (buttonAction: string): boolean => !inToolPanelWindow() && buttonAction === "window" && canPopout();

/** ツールパネルの欄でいま見ているブラウザのタブ（新しいウィンドウへ移せるときだけ。ToolBar の ⌘クリックと同じく、移すのはこのタブ） */
function poppableTab(sideKey: string): string | null {
  const state = panelStateOf(sideKey);
  const active = focusedPane(state.layout).active;
  return active !== null && canPopOut(state.tabs.find((t) => t.key === active), sideKey) ? active : null;
}

/** プロジェクトがないとき（一覧が届く前）に hook が読む ID（どの保存の値も指さない。欄は読まない） */
const NO_PROJECT = -1;

/**
 * そのプロジェクトのツールバーの見えている並び（ToolBar が描く並び）と、いまキーを押すと閉じる画面（本体の欄に開いている画面。
 * 欄を別ウィンドウへ移している・既定の動きが別ウィンドウなら閉じない。ToolBar の closesOnRepeat と同じ）・ブラウザのいま見ているタブ（新しいウィンドウへ移せるときだけ）
 */
export function useToolBarViews(projectId: number | undefined) {
  const common = useIsCommonProject(projectId ?? NO_PROJECT);
  const [saved] = useSetting(storage.settings.tabOrder);
  const [buttonAction] = useSetting(storage.settings.sideButtonAction);
  const sideKey = projectId === undefined ? undefined : panelKey("side", projectId);
  const open = usePanelOpen(sideKey);
  const shown = useToolView(projectId ?? NO_PROJECT);
  // 欄を別ウィンドウへ移しているか（⌘K を開いている間は変わらないので、開いたときに 1 回だけ読む。移している間は欄の状態が古いのでタブを移さない）
  const [held] = useState(sidePanelsHandedOut);
  const browserTab = useSyncExternalStore(subscribePanels, () => (sideKey === undefined || held ? null : poppableTab(sideKey)));
  if (projectId === undefined) return { order: [], closing: null, browserTab: null };
  const order = toolBarViewOrder(availableProjectViews("toolPanel", common), toolBarOrderGroups(), saved);
  const closing = open && !held && !opensToolPanelWindow(buttonAction) ? shown : null;
  return { order, closing, browserTab };
}

/**
 * ⌘K から画面を開く（開いていても閉じない）。開く所はツールバーのアイコンを押したときと同じ（ツールパネル。欄を別ウィンドウへ移していればそのウィンドウ、
 * 既定の動きが別ウィンドウならツールパネルの別ウィンドウ）。ほかのプロジェクトの画面なら、先にそのプロジェクトのボードへ移る。本体の欄に開いたら、ピントをその画面へ移す。
 * request があれば、その画面でその 1 件を開く（作業場所のあるものは、開く所のツールパネルをその作業場所に切り替える）
 */
export function openViewFromPalette(projectId: number, view: string, request: ToolViewOpenRequest | null = null): void {
  const toWindow = opensToolPanelWindow(readSetting(storage.settings.sideButtonAction));
  openToolView(projectId, view, request, { toWindow });
  if (!toWindow && !sidePanelsHandedOut() && !inToolPanelWindow()) focusToolView(view);
}

/** 描き終わるまで待つ回数（1 回 1 フレーム。開く動きと読み込みの分） */
const FOCUS_TRIES = 30;

/** 本体のツールパネルに開いた画面へピントを移す（描き終わるのを待つ。閉じている欄（inert）の中・隠した画面には移さない） */
function focusToolView(view: string): void {
  let tries = 0;
  const step = () => {
    const el = document.querySelector<HTMLElement>(`.tool-panel:not([inert]) [data-tool-view="${CSS.escape(view)}"]:not([hidden])`);
    if (el) el.focus({ preventScroll: true });
    else if (++tries < FOCUS_TRIES) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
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
