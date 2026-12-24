// ⌘K の行でできることの計算（純粋）: 右クリックのメニューの項目と、一覧の下の案内に出すキー（どちらも、その行でできることだけを出す）
import type { PaletteItem } from "./paletteItem";

/** 右クリックのメニューの項目（この順に並べる） */
export const ROW_ACTIONS = ["open", "openInWindow", "bindKey", "forget"] as const;
export type RowAction = (typeof ROW_ACTIONS)[number];
export const ROW_ACTION_LABELS: Record<RowAction, string> = {
  open: "開く",
  openInWindow: "別ウィンドウで開く",
  bindKey: "キーを付ける",
  forget: "最近開いたものから消す",
};

type RowShape = Pick<PaletteItem, "openInWindow" | "keyCommand" | "recent" | "stay">;

/**
 * その行の右クリックのメニュー: 開く（いつも）・別ウィンドウで開く（別ウィンドウで開ける行だけ）・キーを付ける（画面・操作の行だけ）・
 * 最近開いたものから消す（何も打たないときの「最近開いたもの」の行だけ）。選んでも閉じない行（「もっと見る」）はメニューを出さない（空）
 */
export function rowActions(item: RowShape, { inRecents }: { inRecents: boolean }): RowAction[] {
  if (item.stay) return [];
  const can: Record<RowAction, boolean> = {
    open: true,
    openInWindow: item.openInWindow !== undefined,
    bindKey: item.keyCommand !== undefined,
    forget: inRecents && item.recent !== undefined,
  };
  return ROW_ACTIONS.filter((a) => can[a]);
}

/** 選んでも後ろの画面が替わらないか（別ウィンドウで開く行・上に重ねて開く行）。替わらなければ、下に開いているダイアログ・ポップオーバーを残す */
export const keepsPage = (item: Pick<PaletteItem, "openInWindow" | "overDialog">, { inWindow }: { inWindow: boolean }): boolean =>
  item.overDialog === true || (inWindow && item.openInWindow !== undefined);

/** メニューの項目の名前: 「開く」は Enter の動きと同じ名前にする（操作の行は「実行」。下の案内とそろえる） */
export function actionLabel(action: RowAction, item: Pick<PaletteItem, "pickLabel">): string {
  return action === "open" ? (item.pickLabel ?? ROW_ACTION_LABELS.open) : ROW_ACTION_LABELS[action];
}

/** 一覧の下の案内: Enter の動きの名前（省けば「開く」）と、別ウィンドウで開けるか（開けない行では ⌘Enter を出さない）。選んでいる行がなければ出さない */
export function footerHint(item: Pick<PaletteItem, "openInWindow" | "pickLabel"> | undefined): { pick: string; openInWindow: boolean } | null {
  if (!item) return null;
  return { pick: item.pickLabel ?? "開く", openInWindow: item.openInWindow !== undefined };
}
