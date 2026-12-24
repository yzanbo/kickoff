import { activeViewOf, parseNamedViews, type NamedView } from "@/foundation/ui/lib/namedViews";
import { sameHiddenCardFields } from "./cardFields";
import { sameChatSort } from "./chatSort";
import { applyView, boardLayout, DEFAULT_CARD_HIDDEN, parseViewState, type BoardKind, type BoardLayout, type BoardLayoutState, type BoardViewState } from "./layout";

// 保存したビュー（ボードの見え方の組に名前を付けたもの。形は layout.ts の BoardViewState）。読み書きは useSavedViews、ここは読み方と比べ方（純粋な関数）

/** 保存したビュー 1 つ（名前を付けた見え方。一覧の操作は土台の useNamedViews） */
export type SavedView = NamedView<BoardViewState>;

/** 保存したビューの一覧を読む（見え方の合わないものは画面に出さない。保存には残る） */
export const parseSavedViews = (list: readonly NamedView[]): SavedView[] => parseNamedViews(list, parseViewState);

/** 画面に出る分け方（boardLayout が読み替えたあとの形）。フィードは返答の新しい順の 1 列なので、レーン・列の分け方は入れない */
const shapeOf = ({ feed, view, laneValue, byGroup, byState, bucketBy }: BoardLayout) => JSON.stringify(feed ? "feed" : { view, laneValue, byGroup, byState, bucketBy });

/**
 * そのボードで同じ見え方か（新しく保存する・上書きする意味があるか）。覚えていても画面に出ない設定（フィードのレーン・列・並び順、選べないレーン・列の分け方）だけが違うものは同じとみなす。
 * 表示項目を持たないビュー（初めからあるビュー）は、初めの表示項目のビューとみなす
 */
export function sameViewState(a: BoardViewState, b: BoardViewState, kind: BoardKind): boolean {
  const layout = boardLayout(a, kind);
  return (
    shapeOf(layout) === shapeOf(boardLayout(b, kind)) &&
    (layout.feed || sameChatSort(a.sort, b.sort)) &&
    a.archive === b.archive &&
    sameHiddenCardFields(a.cardHidden ?? DEFAULT_CARD_HIDDEN, b.cardHidden ?? DEFAULT_CARD_HIDDEN)
  );
}

/** いまの見え方と同じビュー（同じものがいくつもあれば、最後に選んだもの selectedId が先） */
export const sameViewOf = (views: readonly SavedView[], current: BoardLayoutState, kind: BoardKind, selectedId: string) => activeViewOf(views, selectedId, (v) => sameViewState(v.state, current, kind));

/**
 * いまの見え方に合うビュー（選択中の印）。合うのは、当てても見え方の変わらないビュー（表示項目を持たないビューは、当てても表示項目を変えないので、表示項目が違っても合う）。
 * いくつもあれば、最後に選んだもの → 表示項目まで同じもの → いちばん前
 */
export const activeView = (views: readonly SavedView[], current: BoardLayoutState, kind: BoardKind, selectedId: string) =>
  activeViewOf(
    views,
    selectedId,
    (v) => sameViewState(applyView(current, v.state, kind), current, kind),
    (v) => sameViewState(v.state, current, kind),
  );
