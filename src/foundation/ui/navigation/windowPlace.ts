// このウィンドウの中身の所（プロジェクト・作業場所・チャット・ツールバーを持つか）。別ウィンドウの中身が描いている間に宣言し（useDeclareWindowPlace）、
// ⌘K・全文検索など、ウィンドウの上に開くものが読む（useWindowPlace）。本体のウィンドウは宣言しない（null = ツールバーのプロジェクトとツールパネルの作業場所）
import { useEffect } from "react";
import { createCell, useCell } from "@/foundation/ui/store";

export interface WindowPlace {
  /** 中身のプロジェクト（null は本体のツールバーのプロジェクト: 中身にプロジェクトのないウィンドウ） */
  readonly projectId: number | null;
  /** 中身の作業場所（本体は null。省けば、そのプロジェクトのツールパネルの作業場所: ノートのように作業場所を持たない中身） */
  readonly worktree?: string | null;
  /** 中身のチャット（チャットの別ウィンドウ。全文検索の「このチャット」） */
  readonly chatId?: number;
  /** ツールバーを持つ（ツールパネルの別ウィンドウ。⌘1〜⌘9 と画面のキーが、このウィンドウで効く） */
  readonly toolBar?: boolean;
}

/** このウィンドウの所（ウィンドウごとに別のページなので、モジュールの値がそのウィンドウのもの） */
const placeCell = createCell<WindowPlace | null>(null);

/** 別ウィンドウの中身: 描いている間、このウィンドウの所を宣言する（null は宣言しない。描き終えたら外す） */
export function useDeclareWindowPlace(place: WindowPlace | null): void {
  const declared = place !== null;
  const projectId = place?.projectId ?? null;
  // 省いた（ツールパネルの作業場所）と null（本体）を分けて覚える
  const worktree = place === null || place.worktree === undefined ? undefined : place.worktree;
  const chatId = place?.chatId;
  const toolBar = place?.toolBar === true;
  useEffect(() => {
    if (!declared) return undefined;
    placeCell.set({ projectId, ...(worktree === undefined ? {} : { worktree }), ...(chatId === undefined ? {} : { chatId }), ...(toolBar ? { toolBar } : {}) });
    return () => placeCell.set(null);
  }, [declared, projectId, worktree, chatId, toolBar]);
}

/** このウィンドウの所（本体・宣言していない別ウィンドウは null） */
export const useWindowPlace = (): WindowPlace | null => useCell(placeCell);

/** このウィンドウの所を、描く外（開く関数）で読む */
export const currentWindowPlace = (): WindowPlace | null => placeCell.get();
