// サイドバーの行のピント。どの行へ動くかは見えている行の並び（sidebarRows）と行のキーで決め、ここでは DOM を次のことにだけ読む:
// ピントのある行（ピントが行のリンクにあるときだけ）・前にピントのあった行の要素がまだあるか・決まった行の要素の下のリンクへピントを当てて見せる
import type { RowKey } from "./rowKeyModel";
import { focusAfterLoss, spotOf } from "./rowOrderModel";
import { sidebarRows } from "./sidebarStores";

/** 行の要素（ChatRow の li の data-row-key）の下のリンク（子の行は親の行の要素の中にあるので、その行の要素の直下のものだけ。名前を変えている行にはない） */
const linkOf = (key: RowKey): HTMLElement | null => document.querySelector<HTMLElement>(`.workspaces li[data-row-key="${CSS.escape(key)}"] > a.chat-row`);

/** ピントのある行のキー（ピントが行のリンクにあるときだけ。「…」・子の開閉のボタン・下書きの行は行にしない） */
export function focusedRowKey(target: Element | null): RowKey | null {
  const link = target?.closest("a.chat-row");
  return (link?.closest<HTMLElement>("li[data-row-key]")?.dataset.rowKey as RowKey | undefined) ?? null;
}

/** 行のリンクへピントを当て、見えるようにする（まだ描いていない行なら何もしない） */
export function focusRow(key: RowKey): void {
  const link = linkOf(key);
  link?.focus();
  link?.scrollIntoView({ block: "nearest" });
}

/** 行が消えるのを見張る長さ（ミリ秒。操作の結果がサーバーの知らせで届き、描き直されるまで） */
const ROW_WATCH_MS = 3000;

/**
 * キーで操作した行（key）が一覧から消えたら（要対応の行は既読にすると消える）、同じチャットのほかの行か、同じ位置の行へピントを移す
 * （ピントが外れて、続けてキーで操作できなくならないように。移す先は focusAfterLoss）。消える前にピントがほかへ移っていれば何もしない
 */
export function keepRowFocus(key: RowKey): void {
  const link = linkOf(key);
  const rows = sidebarRows();
  const index = spotOf(rows, key);
  if (link === null || index < 0) return;
  const lost = { chatId: rows[index].chatId, index };
  const deadline = performance.now() + ROW_WATCH_MS;
  const check = () => {
    if (link.isConnected) {
      if (performance.now() < deadline) requestAnimationFrame(check);
      return;
    }
    if (document.activeElement !== document.body) return;
    const to = focusAfterLoss(sidebarRows(), lost);
    if (to !== null) linkOf(to)?.focus();
  };
  requestAnimationFrame(check);
}
