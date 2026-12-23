import { useNamedViews } from "@/foundation/ui/hooks/useNamedViews";
import { useBoard } from "./BoardContext";
import { applyView, type BoardViewState } from "./layout";
import { activeView, parseSavedViews } from "./savedViews";
import { storage } from "./storage";

/**
 * 保存したビュー（全プロジェクトのボードとプロジェクトのボードで別の一覧。プロジェクトのボードの一覧はすべてのプロジェクトで共通）と、当てる操作。
 * ビューは見え方の組を覚えるだけで、当てるといまの見え方（BoardContext の view）に書く
 */
export function useSavedViews() {
  const { kind, view: current, patch } = useBoard();
  const list = useNamedViews(kind === "all" ? storage.settings.viewsAll : storage.settings.viewsProject, parseSavedViews);
  return {
    views: list.views,
    current,
    active: activeView(list.views, current),
    /** ビューの見え方を当てる（そのボードで選べないレーンの分け方は、レーンの分け方だけそのまま） */
    apply: (state: BoardViewState) => patch(applyView(current, state, kind)),
    /** いまの見え方に名前を付けて保存する（いちばん後ろに足す） */
    save: (name: string) => list.save(name, current),
    rename: list.rename,
    /** いまの見え方で上書きする */
    overwrite: (id: string) => list.update(id, current),
    remove: list.remove,
    /** ビュー id を target の前・後ろへ動かす（ドラッグの並べ替え） */
    move: list.move,
  };
}
