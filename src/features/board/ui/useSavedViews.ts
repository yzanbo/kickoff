import { useNamedViews } from "@/foundation/ui/hooks/useNamedViews";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { writeSetting } from "@/foundation/ui/storage";
import { useBoard, type BoardContextValue } from "./BoardContext";
import { applyView, type BoardViewState } from "./layout";
import { activeView, parseSavedViews, sameViewOf, sameViewState, type SavedView } from "./savedViews";
import { storage } from "./storage";

const { viewsAll, viewsProject, viewSelectedAll, viewSelectedProject } = storage.settings;
/** ボードの種類ごとの保存（ビューの一覧と、最後に選んだビュー） */
const SAVED = { all: { views: viewsAll, selected: viewSelectedAll }, project: { views: viewsProject, selected: viewSelectedProject } };

type SavedViewList = ReturnType<typeof useNamedViews<BoardViewState>>;

/**
 * 保存したビュー list・ボードの種類といまの見え方・最後に選んだビュー selectedId から、選んでいるビューと当てる操作を作る。
 * ビューは見え方の組を覚えるだけで、当てるといまの見え方（BoardContext の view）に書く。当てた・保存した・上書きしたビューは、最後に選んだものとして覚える
 * （同じ見え方のビューが並んでいても、選んだものに印が付くように）
 */
export function openSavedViews(list: SavedViewList, { kind, view: current, patch }: Pick<BoardContextValue, "kind" | "view" | "patch">, selectedId: string) {
  const { views } = list;
  const remember = (id: string) => writeSetting(SAVED[kind].selected, id);
  return {
    views,
    /** いまの見え方に合うビュー（タブの選択中の印） */
    active: activeView(views, current, kind, selectedId),
    /** いまの見え方と、表示項目まで同じビュー（あれば新しく保存しない） */
    duplicate: sameViewOf(views, current, kind, selectedId),
    /** いまの見え方と、表示項目まで同じか（同じなら上書きしない） */
    same: (view: SavedView) => sameViewState(view.state, current, kind),
    /** ビューの見え方を当てる（そのボードで選べないレーンの分け方は、レーンの分け方だけそのまま） */
    apply: (view: SavedView) => {
      patch(applyView(current, view.state, kind));
      remember(view.id);
    },
    /** いまの見え方に名前を付けて保存する（いちばん後ろに足す） */
    save: (name: string) => {
      remember(list.save(name, current));
    },
    rename: list.rename,
    /** いまの見え方で上書きする */
    overwrite: (id: string) => {
      list.update(id, current);
      remember(id);
    },
    remove: list.remove,
    /** ビュー id を target の前・後ろへ動かす（ドラッグの並べ替え） */
    move: list.move,
  };
}

/** 保存したビュー（全プロジェクトのボードとプロジェクトのボードで別の一覧。プロジェクトのボードの一覧はすべてのプロジェクトで共通）と、当てる操作 */
export function useSavedViews() {
  const board = useBoard();
  const { views, selected } = SAVED[board.kind];
  const list = useNamedViews(views, parseSavedViews);
  const [selectedId] = useSetting(selected);
  return openSavedViews(list, board, selectedId);
}
