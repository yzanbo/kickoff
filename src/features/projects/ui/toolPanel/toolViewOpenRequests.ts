// ツールパネルで画面を見せる関数と、ほかの場所からツールパネル（とその別ウィンドウ・画面だけの別ウィンドウ）の画面で 1 件を開く頼み。
// 頼みは画面ごとに持ち、中身の部品が受け取って開いたら片付ける（同じ頼みで開き直さない）。別ウィンドウへは知らせで届ける（./toolViewDelivery.ts）
import { useEffect } from "react";
import { createCell, useCell } from "@/foundation/ui/store";
import { postToMainWindow } from "@/foundation/ui/navigation/mainWindow";
import { navigate, parse, routeProjectId } from "@/foundation/ui/navigation/router";
import { focusWindow } from "@/foundation/ui/navigation/openPopouts";
import { isPopoutWindow, parsePopout } from "@/foundation/ui/navigation/popout";
import { MAIN_WINDOW_ID } from "@/foundation/ui/navigation/windowId";
import { onWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { currentWindowPlace } from "@/foundation/ui/navigation/windowPlace";
import { revealPage } from "@/foundation/ui/lib/overlays";
import { writeSetting } from "@/foundation/ui/storage";
import type { AppHost } from "@/foundation/ui/shell/points";
import { sidePanelsHandedOut } from "@/features/panel/ui";
import { storage } from "@/features/projects/ui/storage";
import { showToolView, type ToolView } from "./toolView";
import { SIDE_WINDOW, sendToWindow, windowDeliveryHosts } from "./toolViewDelivery";
import type { ToolViewOpenRequest } from "./toolViewRequest";

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /**
     * メインのウィンドウのツールパネルで、その画面を見せる（1 件があれば開く）。別ウィンドウから頼まれたとき（toolViewHosts が受ける）。
     * toWindow・focus は openToolView と同じ
     */
    toolViewShow: { projectId: number; view: ToolView; request: ToolViewOpenRequest | null; toWindow?: boolean; focus?: boolean };
  }
}

/** 画面 1 つへの頼み（ツールパネルは画面を 1 つずつ見せるので、プロジェクトに 1 つ。前の頼みは置き換える） */
interface PendingRequest {
  view: ToolView;
  request: ToolViewOpenRequest;
}

/** このウィンドウの、プロジェクトごとの頼み */
const requests = createCell<ReadonlyMap<number, PendingRequest>>(new Map());

/** このウィンドウのツールパネル（別ウィンドウならそのウィンドウの画面）のその画面で開くよう頼む */
const requestToolViewOpen = (projectId: number, view: ToolView, request: ToolViewOpenRequest): void => requests.set((m) => new Map(m).set(projectId, { view, request }));

/** 受け取って開いた頼みを片付ける（その画面への頼みだけ） */
export function takeToolViewOpenRequest(projectId: number, view: ToolView): void {
  requests.set((m) => {
    if (m.get(projectId)?.view !== view) return m;
    const next = new Map(m);
    next.delete(projectId);
    return next;
  });
}

/** 見せている画面（view）のほかへの頼みを捨てる（画面の切り替えを、書きかけの確かめでやめた。残すと、あとでその画面を開いたときに勝手に開く） */
export function dropOtherToolViewRequests(projectId: number, view: ToolView): void {
  const pending = requests.get().get(projectId);
  if (pending && pending.view !== view) takeToolViewOpenRequest(projectId, pending.view);
}

/** そのプロジェクトのその画面への頼み */
export function useToolViewOpenRequest(projectId: number, view: ToolView): ToolViewOpenRequest | undefined {
  return useCell(requests, (m) => {
    const pending = m.get(projectId);
    return pending?.view === view ? pending.request : undefined;
  });
}

/** このウィンドウがツールパネルの別ウィンドウか（ツールパネルの画面は、このウィンドウの中で開く） */
export const inToolPanelWindow = (): boolean => parsePopout(location.hash)?.kind === "side";

/** このウィンドウがツールパネルを描いているか（ツールパネルの別ウィンドウか、ツールパネルを別ウィンドウへ移していないメインのウィンドウ） */
export const drawsToolPanel = (): boolean => inToolPanelWindow() || (!isPopoutWindow() && !sidePanelsHandedOut());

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

/** openToolView の開き方（replace: ボードへ移るときに履歴を置き換える。toWindow・focus は openToolView の説明のとおり） */
interface OpenToolViewOptions {
  replace?: boolean;
  toWindow?: boolean;
  focus?: boolean;
}

/**
 * そのプロジェクトの画面をツールパネルで見せる（ボード・チャット以外の画面はどれもここで開く。request があればその 1 件を開くよう頼む）。
 * ツールパネルは真ん中のプロジェクトのものなので、真ん中が別のプロジェクト・全プロジェクトの画面なら、先にそのプロジェクトのボードへ移る。
 * 閉じていれば開き、別ウィンドウへ移していればそのウィンドウで開いて前に出す（頼みはそのウィンドウへ送る。開きかけのウィンドウにも届く）。
 * ほかの別ウィンドウから頼まれたらメインのウィンドウに送る（ツールパネルの別ウィンドウの中なら、そのウィンドウが見せているプロジェクトの画面はそのウィンドウで開き、
 * ほかのプロジェクトの画面はメインのウィンドウをそのプロジェクトに移してから）。メインのウィンドウを前に出すのは、メインのウィンドウの欄に開くときだけ。
 * toWindow: ツールパネルの別ウィンドウで開く（右上のツールパネルのボタンの既定の動きが別ウィンドウのときに、ツールバーのアイコンと同じ所へ開く ⌘K）。
 * focus: メインのウィンドウの欄に開いたら、ピントをその画面へ移す（⌘K）。
 * 返すのは、このウィンドウに見せたか（ツールパネルの別ウィンドウ・メインのウィンドウに頼んだら false）。別ウィンドウから頼まれたメインのウィンドウの受け手
 * （showRequested・notes の showNote の受け手）は、これが true のときだけメインのウィンドウを前に出す（どこに見せたかを受け手が読み直さない）
 */
export function openToolView(projectId: number, view: ToolView, request: ToolViewOpenRequest | null = null, options: OpenToolViewOptions = {}): boolean {
  const popout = parsePopout(location.hash);
  if (popout?.kind === "side" && (currentWindowPlace()?.projectId ?? projectId) === projectId) {
    writeSetting(storage.settings.sideView(projectId), view);
    if (request) requestToolViewOpen(projectId, view, request);
    return true;
  }
  const { toWindow, focus } = options;
  if (popout) {
    postToMainWindow("toolViewShow", { projectId, view, request, ...(toWindow ? { toWindow } : {}), ...(focus ? { focus } : {}) }, { show: "receiver" });
    return false;
  }
  return openInMainWindow(projectId, view, request, options);
}

/** メインのウィンドウ: ツールパネル（移している・toWindow なら、その別ウィンドウ）で見せて、頼みを渡す。このウィンドウの欄に見せたかを返す（ツールパネルの別ウィンドウなら false） */
function openInMainWindow(projectId: number, view: ToolView, request: ToolViewOpenRequest | null, { replace, toWindow, focus }: OpenToolViewOptions): boolean {
  if (routeProjectId(parse(location.hash)) !== projectId) navigate({ name: "project", id: projectId, tab: "board" }, { replace });
  const inWindow = showToolView(projectId, view, { toWindow });
  if (focus && !inWindow) focusToolView(view);
  if (request) {
    if (inWindow) sendToWindow({ target: SIDE_WINDOW, projectId, view, request });
    else requestToolViewOpen(projectId, view, request);
  }
  return !inWindow;
}

/** メインのウィンドウ: 別ウィンドウから頼まれた画面を開き、このウィンドウの欄に開いたら前に出す（ツールパネルの別ウィンドウに開いたら、そちらが前に出る） */
function showRequested({ projectId, view, request, toWindow, focus }: { projectId: number; view: ToolView; request: ToolViewOpenRequest | null; toWindow?: boolean; focus?: boolean }): void {
  if (!openInMainWindow(projectId, view, request, { toWindow, focus })) return;
  revealPage();
  focusWindow(MAIN_WINDOW_ID);
}

/** ツールパネルへの頼みの受け手（メインのウィンドウはほかの別ウィンドウからの頼み。別ウィンドウへの頼みの受け手と送り直しは toolViewDelivery） */
export const toolViewHosts: AppHost[] = [
  {
    id: "projects.toolViewShow",
    windows: "main",
    useEffect: () => useEffect(() => onWindowMessage("toolViewShow", showRequested), []),
  },
  ...windowDeliveryHosts(requestToolViewOpen),
];
