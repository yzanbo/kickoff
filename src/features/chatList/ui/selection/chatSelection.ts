import type { Placement } from "@/foundation/ui/lib/floating";
import { type Spot, useMultiSelect } from "@/foundation/ui/hooks/useMultiSelect";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { ensureAllRows } from "@/foundation/ui/hooks/useProgressiveRows";

/**
 * サイドバー・ボードで選んだチャット（それぞれ 1 つずつ持つ。決まりは useMultiSelect: ⌘ を押しながらクリックで足す・外す、Shift で前に選んだものからの範囲を足す。
 * ふつうのクリックで解く。範囲は画面の並び順。まだ何も選んでいなければ、開いているチャットも Finder と同じく選んだものに入れて起点にする）。
 * 選んだものは、下のまとめて操作する欄（SelectionBar）と右クリックのメニューで、まとめてアーカイブ・移動・既読・削除する
 */
export interface ChatSelection {
  ids: ReadonlySet<number>;
  has: (id: number) => boolean;
  /**
   * 行のクリック（⌘ / Shift なら選んで true。修飾キーがなければ選ぶのをやめて false）。row は押したサイドバーの行
   * （同じチャットが要対応と下の一覧の 2 か所に出るとき、Shift の範囲を押した行の位置で決める。ボードのカードは渡さない）
   */
  click: (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }, id: number, row?: HTMLElement) => boolean;
  /** 選んでいるものに足す（キーボードの Shift+↑↓。row はその行。click と同じく起点の位置に使う） */
  add: (id: number, row?: HTMLElement) => void;
  clear: () => void;
  /** 選んでいるチャットを右クリックしたとき: まとめて操作するメニューを開く */
  openMenu: (at: Placement) => void;
  menuAt: Placement | null;
  closeMenu: () => void;
}

/** サイドバーの行の要素（画面の並び順をここから取る） */
const CHAT_ROW_SELECTOR = ".workspaces a.chat-row[data-chat-id]";
/**
 * scope の中の行の、上からの並び（横スライドの裏のプロジェクト（inert）・閉じているまとまりの中は除く）。
 * ignoreInertOf はその要素そのものの inert を見ない（サイドバーを閉じていても、中の並びを読むとき）
 */
const shownRows = (scope: ParentNode, ignoreInertOf: Element | null = null) =>
  [...scope.querySelectorAll<HTMLElement>(CHAT_ROW_SELECTOR)].filter((el) => [null, ignoreInertOf].includes(el.closest("[inert]")) && !el.closest(".collapse:not(.open)"));

/** 画面に出ている行の、上からの並び */
export const visibleRows = () => shownRows(document);

/**
 * 行の上からの並びのチャット（同じチャットの 2 つ目からの行は除く。次・前のチャットを開く）。visibleRows と同じく横スライドの裏・閉じているまとまりは除くが、
 * root（サイドバー）そのものの inert は見ない（サイドバーを閉じていても、開いたときと同じ並びで開く）
 */
export function rowChatOrder(root: Element): number[] {
  ensureAllRows();
  const rows = shownRows(root, root);
  return [...new Set(rows.map((el) => Number(el.dataset.chatId)))];
}
const rowIds = () => visibleRows().map((el) => Number(el.dataset.chatId));
/** 行の要素の行のキー（行の要素 li.chat-row-item の data-row-key。子の行は親の行の要素の中にあるので、いちばん近いもの） */
const rowKeyOfRow = (el: Element) => el.closest<HTMLElement>("[data-row-key]")?.dataset.rowKey;
/**
 * サイドバーの行の、画面の並び（rowIds）の中の位置。行のキーで引く（起点にした行が描き直されて要素が替わっても、同じ行の位置を返す。
 * 要素で引くと -1 になり、同じチャットが 2 か所に出るとき範囲が最初の行から始まる）。行が消えていれば -1（useMultiSelect は同じチャットの最初の位置を使う）
 */
const rowSpot = (row: HTMLElement | undefined): Spot | undefined => {
  if (!row) return undefined;
  const key = rowKeyOfRow(row);
  return () => visibleRows().findIndex((el) => (key === undefined ? el === row : rowKeyOfRow(el) === key));
};

/** 行が消えるのを見張る長さ（ミリ秒。操作の結果がサーバーの知らせで届き、描き直されるまで） */
const ROW_WATCH_MS = 3000;

/**
 * キーで操作した行が一覧から消えたら（要対応の行は既読にすると消える）、同じチャットのほかの行か、同じ位置の行へピントを移す
 * （ピントが外れて、続けてキーで操作できなくならないように）。消える前にピントがほかへ移っていれば何もしない
 */
export function keepRowFocus(row: HTMLElement): void {
  const index = visibleRows().indexOf(row);
  const deadline = performance.now() + ROW_WATCH_MS;
  const check = () => {
    if (row.isConnected) {
      if (performance.now() < deadline) requestAnimationFrame(check);
      return;
    }
    if (document.activeElement !== document.body) return;
    const rows = visibleRows();
    (rows.find((el) => el.dataset.chatId === row.dataset.chatId) ?? rows.at(Math.min(index, rows.length - 1)))?.focus();
  };
  requestAnimationFrame(check);
}

/**
 * 選んでいる状態（existing: いまあるチャット。消えたものは選択から外す。order: 範囲を決める画面の並び。省けばサイドバーの行。ボードは board の boardCardIds。
 * current: 開いているチャット（null は開いていない）。⌘ / Shift で選び始めたとき、それも選んだものに入れる）
 */
export function useChatSelectionState(existing: readonly number[], order: () => readonly number[] = rowIds, current: number | null = null): ChatSelection {
  const select = useMultiSelect(existing, order);
  // 選んだチャットをまとめて操作する右クリックのメニュー
  const menu = useContextMenu();
  return {
    ids: select.ids,
    has: select.has,
    click: (e, id, row) => {
      // Shift の範囲は画面に並ぶ行から決めるので、開いた直後でまだ描いていない行があれば先にすべて描く
      if (e.shiftKey) ensureAllRows();
      return select.click(e, id, current, rowSpot(row));
    },
    add: (id, row) => select.add(id, rowSpot(row)),
    clear: () => {
      select.clear();
      menu.close();
    },
    openMenu: (at) => menu.openAt(at),
    menuAt: menu.menu?.at ?? null,
    closeMenu: menu.close,
  };
}
