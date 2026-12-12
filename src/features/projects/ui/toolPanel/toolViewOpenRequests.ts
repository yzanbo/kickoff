// ツールパネルで画面を見せる関数と、ほかの場所からツールパネルで開くよう頼まれたファイル・ノート・履歴のコミット（と新しいノートを作る頼み）。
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
import { showToolView, type ToolView } from "./toolView";

/** 履歴で選ぶよう頼まれたコミット（hash は番号の全体。path はそのコミットで変わったファイルで、なければ null。worktree は作業場所のワークツリーで、本体なら省く） */
export interface CommitTarget {
  hash: string;
  path: string | null;
  worktree?: string;
}

/**
 * ツールパネルで開くよう頼まれたもの（ファイル・ノート・履歴のコミット）。ノートの projectId はノートのプロジェクト
 * （共通のノートは、ツールパネルのプロジェクトと違う見えないプロジェクトのもの）。area は notes の置き場の名前（projects は notes を読まないので文字で持ち、notes が読み直す）。
 * newNote はノートの画面で新しいノートを作る頼み（どの欄に作るかはノートの画面が決める）
 */
export type ToolViewOpenRequest =
  | { kind: "file"; file: FileTarget }
  | { kind: "note"; projectId: number; area: string; path: string; line?: number }
  | { kind: "newNote" }
  | { kind: "commit"; commit: CommitTarget };

declare module "@/foundation/ui/navigation/windowBus" {
  interface WindowMessageMap {
    /** メインのウィンドウのツールパネルで、その画面を見せる（ファイル・ノートなら開く）。別ウィンドウから頼まれたとき（toolViewHosts が受ける） */
    toolViewShow: { projectId: number; view: ToolView; request: ToolViewOpenRequest | null };
    /** ツールパネルの別ウィンドウで、ファイル・ノートを開く（ツールパネルを別ウィンドウへ移している間に、メインのウィンドウから。toolViewHosts が受ける） */
    toolViewOpenRequest: { projectId: number; request: ToolViewOpenRequest };
  }
}

/** プロジェクトごとの頼み */
const requests = createCell<ReadonlyMap<number, ToolViewOpenRequest>>(new Map());

/** そのプロジェクトのツールパネルで開くよう頼む（前の頼みは置き換える） */
const requestToolViewOpen = (projectId: number, request: ToolViewOpenRequest): void => requests.set((m) => new Map(m).set(projectId, request));

/** 受け取って開いた頼みを片付ける */
export function takeToolViewOpenRequest(projectId: number): void {
  requests.set((m) => {
    if (!m.has(projectId)) return m;
    const next = new Map(m);
    next.delete(projectId);
    return next;
  });
}

/** そのプロジェクトのツールパネルへの頼み（kind の種類のものだけ） */
export function useToolViewOpenRequest<K extends ToolViewOpenRequest["kind"]>(projectId: number, kind: K): Extract<ToolViewOpenRequest, { kind: K }> | undefined {
  const request = useCell(requests, (m) => m.get(projectId));
  return request?.kind === kind ? (request as Extract<ToolViewOpenRequest, { kind: K }>) : undefined;
}

/** このウィンドウがツールパネルの別ウィンドウか（ツールパネルの画面は、このウィンドウの中で開く） */
export const inToolPanelWindow = (): boolean => parsePopout(location.hash)?.kind === "side";

/**
 * そのプロジェクトの画面をツールパネルで見せる（ボード・チャット以外の画面はどれもここで開く。ファイル・ノートなら request で開くよう頼む）。
 * ツールパネルは真ん中のプロジェクトのものなので、真ん中が別のプロジェクト・全プロジェクトの画面なら、先にそのプロジェクトのボードへ移る。
 * 閉じていれば開き、別ウィンドウへ移していればそのウィンドウで開いて前に出す（頼みはそのウィンドウへ送る）。
 * ほかの別ウィンドウから頼まれたらメインのウィンドウに送る（ツールパネルの別ウィンドウの中なら、そのウィンドウで開く）。
 * toWindow: ツールパネルの別ウィンドウで開く（右上のツールパネルのボタンの既定の動きが別ウィンドウのときに、ツールバーのアイコンと同じ所へ開く ⌘K）
 */
export function openToolView(projectId: number, view: ToolView, request: ToolViewOpenRequest | null = null, { replace, toWindow }: { replace?: boolean; toWindow?: boolean } = {}): void {
  const popout = parsePopout(location.hash);
  if (popout?.kind === "side") {
    writeSetting(storage.settings.sideView(projectId), view);
    if (request) requestToolViewOpen(projectId, request);
    return;
  }
  if (popout) return postToMainWindow("toolViewShow", { projectId, view, request });
  if (routeProjectId(parse(location.hash)) !== projectId) navigate({ name: "project", id: projectId, tab: "board" }, { replace });
  showToolView(projectId, view, { toWindow });
  if (!request) return;
  if (sidePanelsHandedOut()) postWindowMessage("toolViewOpenRequest", { projectId, request });
  else requestToolViewOpen(projectId, request);
}

/** ツールパネルへの頼みの受け手（メインのウィンドウはほかの別ウィンドウからの頼み、ツールパネルの別ウィンドウはメインのウィンドウからの頼み） */
export const toolViewHosts: AppHost[] = [
  {
    id: "projects.toolViewShow",
    windows: "main",
    useEffect: () => useEffect(() => onWindowMessage("toolViewShow", (m) => openToolView(m.projectId, m.view, m.request)), []),
  },
  {
    id: "projects.toolViewOpenRequest",
    windows: "popout",
    useEffect: () =>
      useEffect(
        () =>
          onWindowMessage("toolViewOpenRequest", (m) => {
            if (inToolPanelWindow()) requestToolViewOpen(m.projectId, m.request);
          }),
        [],
      ),
  },
];
