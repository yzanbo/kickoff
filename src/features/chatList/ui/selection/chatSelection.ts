import type { Placement } from "@/foundation/ui/lib/floating";
import { type Spot, useMultiSelect } from "@/foundation/ui/hooks/useMultiSelect";
import { useContextMenu } from "@/foundation/ui/kit/useContextMenu";
import { ensureAllRows } from "@/foundation/ui/hooks/useProgressiveRows";

/**
 * サイドバー・ボードで選んだチャット（それぞれ 1 つずつ持つ。決まりは useMultiSelect: ⌘ を押しながらクリックで足す・外す、Shift で前に選んだものからの範囲を足す。
 * ふつうのクリックで解く。範囲はその画面の並び。まだ何も選んでいなければ、開いているチャットも Finder と同じく選んだものに入れて起点にする）。
 * 選んだものは、下のまとめて操作する欄（SelectionBar）と右クリックのメニューで、まとめてアーカイブ・移動・既読・削除する
 */
export interface ChatSelection {
  ids: ReadonlySet<number>;
  has: (id: number) => boolean;
  /**
   * 行のクリック（⌘ / Shift なら選んで true。修飾キーがなければ選ぶのをやめて false）。row は押したサイドバーの行のキー
   * （同じチャットが要対応と下の一覧の 2 か所に出るとき、Shift の範囲を押した行の位置で決める。ボードのカードは渡さない）
   */
  click: (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }, id: number, row?: string) => boolean;
  /** 選んでいるものに足す（キーボードの Shift+↑↓。row はその行のキー。click と同じく起点の位置に使う） */
  add: (id: number, row?: string) => void;
  /** ids だけを外す（まとめての操作が済んだもの。操作の間に選んだものは残す） */
  remove: (ids: readonly number[]) => void;
  clear: () => void;
  /** 選んでいるチャットを右クリックしたとき: まとめて操作するメニューを開く */
  openMenu: (at: Placement) => void;
  menuAt: Placement | null;
  closeMenu: () => void;
}

/**
 * 選んでいる状態（existing: いまあるチャット。消えたものは選択から外す。order: 範囲を決める画面の並び（サイドバーは見えている行の並びで、2 か所に出るチャットは 2 回入る。
 * ボードは board の boardRange: 描き分けのモデルの並び）。current: 開いているチャット（null は開いていない）。⌘ / Shift で選び始めたとき、それも選んだものに入れる。
 * spot: 行のキーから、その行の order の中の位置を引く（同じチャットが 2 か所に出る画面だけ渡す。ボードは渡さない））
 */
export function useChatSelectionState(existing: readonly number[], order: () => readonly number[], current: number | null = null, spot?: (row: string) => Spot): ChatSelection {
  const select = useMultiSelect(existing, order);
  // 選んだチャットをまとめて操作する右クリックのメニュー。選んだものがなくなったら閉じる（描いている間に合わせ直す。開いたままだと、次に選んだときに前の場所へ出る）
  const menu = useContextMenu();
  if (menu.isOpen && select.ids.size === 0) menu.close();
  const spotOf = (row: string | undefined) => (row === undefined ? undefined : spot?.(row));
  return {
    ids: select.ids,
    has: select.has,
    click: (e, id, row) => {
      // 開いた直後でまだ描いていない行があれば、先にすべて描く（範囲はモデルの並びで決まるが、範囲に入った行・カードをすぐ選んだ印つきで見せる）
      if (e.shiftKey) ensureAllRows();
      return select.click(e, id, current, spotOf(row));
    },
    add: (id, row) => select.add(id, spotOf(row)),
    remove: select.remove,
    clear: () => {
      select.clear();
      menu.close();
    },
    openMenu: (at) => menu.openAt(at),
    menuAt: menu.menu?.at ?? null,
    closeMenu: menu.close,
  };
}
