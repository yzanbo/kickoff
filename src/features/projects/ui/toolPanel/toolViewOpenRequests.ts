// ツールパネルで画面を見せる関数と、ほかの場所からツールパネル（とその別ウィンドウ・画面だけの別ウィンドウ）の画面で 1 件を開く頼み。
// 頼みは画面ごとに持ち、中身の部品が受け取って開いたら片付ける（同じ頼みで開き直さない）。別ウィンドウへは知らせで届ける（./toolViewDelivery.ts）
import { useEffect } from "react";
import { createCell, useCell } from "@/foundation/ui/store";
import { navigate, parse, routeProjectId } from "@/foundation/ui/navigation/router";
import { parsePopout } from "@/foundation/ui/navigation/popout";
import { onWindowMessage, postToMainWindow } from "@/foundation/ui/navigation/windowBus";
import { writeSetting } from "@/foundation/ui/storage";
import type { AppHost } from "@/foundation/ui/shell/points";
import { sidePanelsHandedOut } from "@/features/panel/ui";
import { storage } from "@/features/projects/ui/storage";
import { showToolView, type ToolView } from "./toolView";
import { SIDE_WINDOW, sendToWindow, windowDeliveryHosts } from "./toolViewDelivery";
import type { ToolViewOpenRequest } from "./toolViewRequest";

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** メインのウィンドウのツールパネルで、その画面を見せる（1 件があれば開く）。別ウィンドウから頼まれたとき（toolViewHosts が受ける） */
    toolViewShow: { projectId: number; view: ToolView; request: ToolViewOpenRequest | null };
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

/** そのプロジェクトのその画面への頼み */
export function useToolViewOpenRequest(projectId: number, view: ToolView): ToolViewOpenRequest | undefined {
  return useCell(requests, (m) => {
    const pending = m.get(projectId);
    return pending?.view === view ? pending.request : undefined;
  });
}

/** このウィンドウがツールパネルの別ウィンドウか（ツールパネルの画面は、このウィンドウの中で開く） */
export const inToolPanelWindow = (): boolean => parsePopout(location.hash)?.kind === "side";

/**
 * そのプロジェクトの画面をツールパネルで見せる（ボード・チャット以外の画面はどれもここで開く。request があればその 1 件を開くよう頼む）。
 * ツールパネルは真ん中のプロジェクトのものなので、真ん中が別のプロジェクト・全プロジェクトの画面なら、先にそのプロジェクトのボードへ移る。
 * 閉じていれば開き、別ウィンドウへ移していればそのウィンドウで開いて前に出す（頼みはそのウィンドウへ送る。開きかけのウィンドウにも届く）。
 * ほかの別ウィンドウから頼まれたらメインのウィンドウに送る（ツールパネルの別ウィンドウの中なら、そのウィンドウで開く）。
 * toWindow: ツールパネルの別ウィンドウで開く（右上のツールパネルのボタンの既定の動きが別ウィンドウのときに、ツールバーのアイコンと同じ所へ開く ⌘K）
 */
export function openToolView(projectId: number, view: ToolView, request: ToolViewOpenRequest | null = null, { replace, toWindow }: { replace?: boolean; toWindow?: boolean } = {}): void {
  const popout = parsePopout(location.hash);
  if (popout?.kind === "side") {
    writeSetting(storage.settings.sideView(projectId), view);
    if (request) requestToolViewOpen(projectId, view, request);
    return;
  }
  if (popout) return postToMainWindow("toolViewShow", { projectId, view, request });
  if (routeProjectId(parse(location.hash)) !== projectId) navigate({ name: "project", id: projectId, tab: "board" }, { replace });
  // 別ウィンドウで見せるか（showToolView と同じ決め方。読むのは開く前: 開いたあとは移し終えるまで移したことにならないため）
  const inWindow = toWindow === true || sidePanelsHandedOut();
  showToolView(projectId, view, { toWindow });
  if (!request) return;
  if (inWindow) sendToWindow({ target: SIDE_WINDOW, projectId, view, request });
  else requestToolViewOpen(projectId, view, request);
}

/** ツールパネルへの頼みの受け手（メインのウィンドウはほかの別ウィンドウからの頼み。別ウィンドウへの頼みの受け手と送り直しは toolViewDelivery） */
export const toolViewHosts: AppHost[] = [
  {
    id: "projects.toolViewShow",
    windows: "main",
    useEffect: () => useEffect(() => onWindowMessage("toolViewShow", (m) => openToolView(m.projectId, m.view, m.request)), []),
  },
  ...windowDeliveryHosts(requestToolViewOpen),
];
