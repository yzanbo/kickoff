// 右サイドバーで画面を見せる口と、ほかの場所から右サイドバーで開くよう頼まれたファイル・ノート。
// 頼みは中身の部品が受け取って開いたら片付ける（同じ頼みで開き直さない）
import { useEffect } from "react";
import { createCell, useCell } from "@/foundation/ui/store";
import { navigate, parse, routeProjectId, type FileTarget } from "@/foundation/ui/navigation/router";
import { parsePopout } from "@/foundation/ui/navigation/popout";
import { onWindowMessage, postToMainWindow, postWindowMessage } from "@/foundation/ui/navigation/windowBus";
import { writeSetting } from "@/foundation/ui/storage";
import type { AppHost } from "@/foundation/ui/shell/points";
import { sidePanelsHandedOut } from "@/features/panel/ui";
import { storage } from "@/features/projects/ui/storage";
import { showSideView, type SideView } from "./sideView";

/**
 * 右サイドバーで開くよう頼まれたもの（ファイル・ノート）。ノートの projectId はノートのプロジェクト
 * （共通のノートは、右サイドバーのプロジェクトと違う見えないプロジェクトのもの）。area は notes の置き場の名前（projects は notes を読まないので文字で持ち、notes が読み直す）
 */
export type SideOpenRequest = { kind: "file"; file: FileTarget } | { kind: "note"; projectId: number; area: string; path: string; line?: number };

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** メインのウィンドウの右サイドバーで、その画面を見せる（ファイル・ノートなら開く）。別ウィンドウから頼まれたとき（sideHosts が受ける） */
    sideShow: { projectId: number; view: SideView; request: SideOpenRequest | null };
    /** 右サイドバーの別ウィンドウで、ファイル・ノートを開く（右サイドバーを別ウィンドウへ移している間に、メインのウィンドウから。sideHosts が受ける） */
    sideOpenRequest: { projectId: number; request: SideOpenRequest };
  }
}

/** プロジェクトごとの頼み */
const requests = createCell<ReadonlyMap<number, SideOpenRequest>>(new Map());

/** そのプロジェクトの右サイドバーで開くよう頼む（前の頼みは置き換える） */
const requestSideOpen = (projectId: number, request: SideOpenRequest): void => requests.set((m) => new Map(m).set(projectId, request));

/** 受け取って開いた頼みを片付ける */
export function takeSideOpenRequest(projectId: number): void {
  requests.set((m) => {
    if (!m.has(projectId)) return m;
    const next = new Map(m);
    next.delete(projectId);
    return next;
  });
}

/** そのプロジェクトの右サイドバーへの頼み（kind の種類のものだけ） */
export function useSideOpenRequest<K extends SideOpenRequest["kind"]>(projectId: number, kind: K): Extract<SideOpenRequest, { kind: K }> | undefined {
  const request = useCell(requests, (m) => m.get(projectId));
  return request?.kind === kind ? (request as Extract<SideOpenRequest, { kind: K }>) : undefined;
}

/**
 * そのプロジェクトの画面を右サイドバーで見せる（ボード・チャット以外の画面はどれもここで開く。ファイル・ノートなら request で開くよう頼む）。
 * 右サイドバーは真ん中のプロジェクトのものなので、真ん中が別のプロジェクト・全プロジェクトの画面なら、先にそのプロジェクトのボードへ移る。
 * 閉じていれば開き、別ウィンドウへ移していればそのウィンドウで開いて前に出す（頼みはそのウィンドウへ送る）。
 * ほかの別ウィンドウから頼まれたらメインのウィンドウに送る（右サイドバーの別ウィンドウの中なら、そのウィンドウで開く）
 */
export function openSideView(projectId: number, view: SideView, request: SideOpenRequest | null = null, { replace }: { replace?: boolean } = {}): void {
  const popout = parsePopout(location.hash);
  if (popout?.kind === "side") {
    writeSetting(storage.settings.sideView(projectId), view);
    if (request) requestSideOpen(projectId, request);
    return;
  }
  if (popout) return postToMainWindow("sideShow", { projectId, view, request });
  if (routeProjectId(parse(location.hash)) !== projectId) navigate({ name: "project", id: projectId, tab: "board" }, { replace });
  showSideView(projectId, view);
  if (!request) return;
  if (sidePanelsHandedOut()) postWindowMessage("sideOpenRequest", { projectId, request });
  else requestSideOpen(projectId, request);
}

/** 右サイドバーへの頼みの受け手（メインのウィンドウはほかの別ウィンドウからの頼み、右サイドバーの別ウィンドウはメインのウィンドウからの頼み） */
export const sideHosts: AppHost[] = [
  {
    id: "projects.sideShow",
    windows: "main",
    useEffect: () => useEffect(() => onWindowMessage("sideShow", (m) => openSideView(m.projectId, m.view, m.request)), []),
  },
  {
    id: "projects.sideOpenRequest",
    windows: "popout",
    useEffect: () =>
      useEffect(
        () =>
          onWindowMessage("sideOpenRequest", (m) => {
            if (parsePopout(location.hash)?.kind === "side") requestSideOpen(m.projectId, m.request);
          }),
        [],
      ),
  },
];
