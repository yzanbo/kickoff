import { useNamedViews } from "@/foundation/ui/hooks/useNamedViews";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { storage } from "./storage";
import { activeSidebarView, parseSidebarViews } from "./viewFields";
import { applySidebarView, useSidebarViewState, type SidebarView, type SidebarViewState } from "./viewSettings";

/**
 * サイドバーのビュー（見出しのタブ・⚙ のポップオーバー・設定の画面で共通）と、いまの見え方・当てる操作。
 * 見え方の設定（並べ方・まとめ方など）はそれぞれの設定のまま読み書きし、ビューはその組を覚えるだけ（項目の表は viewFields.ts）。
 * selected は最後に選んだビュー（⚙ のポップオーバーの「上書き」の先。それがいまの見え方に合わず、ほかに合うビューがあれば、そちらを選んでいるものとみなす）
 */
export function useSidebarViews() {
  const list = useNamedViews(storage.settings.savedViews, parseSidebarViews);
  const { views } = list;
  const [selectedId, setSelectedId] = useSetting(storage.settings.viewSelected);
  const current = useSidebarViewState();
  const active = activeSidebarView(views, current, selectedId);
  /** 選んでいるビュー（いまの見え方に合うもの。なければ最後に選んだもの） */
  const selected = active ?? views.find((v) => v.id === selectedId);

  return {
    views,
    current,
    /** いまの見え方に合うビュー（タブの選択中・設定の「表示中」の印） */
    active,
    selected,
    /** まだ一度もビューを選んでいないか（初めて開いたときに最初のビューを当てる） */
    neverSelected: selectedId === "",
    /** いまの見え方の一部を変える（⚙ のポップオーバー） */
    set: applySidebarView,
    /** ビューを選ぶ（見え方を当て、上書きの先として覚える） */
    apply: (view: SidebarView) => {
      applySidebarView(view.state);
      setSelectedId(view.id);
    },
    /** いまの見え方に名前を付けて保存する（いちばん後ろに足し、選んでいるものにする）。足したビューの ID を返す */
    save: (name: string): string => {
      const id = list.save(name, current);
      setSelectedId(id);
      return id;
    },
    rename: list.rename,
    /** いまの見え方で上書きする */
    overwrite: (id: string) => list.update(id, current),
    /** 中身を変える（設定の画面。そのビューを選んでいれば、いまの見え方にも当てる） */
    update: (id: string, state: SidebarViewState) => {
      list.update(id, state);
      if (selected?.id === id) applySidebarView(state);
    },
    remove: list.remove,
    /** ビュー id を target の前・後ろへ動かす（ドラッグ・設定の画面の上下） */
    move: list.move,
  };
}

export type SidebarViews = ReturnType<typeof useSidebarViews>;
