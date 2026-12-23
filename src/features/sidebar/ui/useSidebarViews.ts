import { useNamedViews } from "@/foundation/ui/hooks/useNamedViews";
import { useSetting } from "@/foundation/ui/hooks/useSetting";
import { writeSetting } from "@/foundation/ui/storage";
import { storage } from "./storage";
import { activeSidebarView, parseSidebarViews } from "./viewFields";
import { applySidebarView, useSidebarViewState, type SidebarView, type SidebarViewState } from "./viewSettings";

type SidebarViewList = ReturnType<typeof useNamedViews<SidebarViewState>>;

/**
 * 保存したビュー list・いまの見え方 current・最後に選んだビュー selectedId から、選んでいるビューと当てる操作を作る。
 * 見え方の設定（並べ方・まとめ方など）はそれぞれの設定のまま読み書きし、ビューはその組を覚えるだけ（項目の表は viewFields.ts）。
 * selected は最後に選んだビュー（⚙ のポップオーバーの「上書き」の先。それがいまの見え方に合わず、ほかに合うビューがあれば、そちらを選んでいるものとみなす）
 */
export function openSidebarViews(list: SidebarViewList, current: SidebarViewState, selectedId: string) {
  const { views } = list;
  const active = activeSidebarView(views, current, selectedId);
  /** 選んでいるビュー（いまの見え方に合うもの。なければ最後に選んだもの） */
  const selected = active ?? views.find((v) => v.id === selectedId);
  const remember = (id: string) => writeSetting(storage.settings.viewSelected, id);
  /** 見え方を当て、上書きの先として覚える */
  const select = (id: string, state: SidebarViewState) => {
    applySidebarView(state);
    remember(id);
  };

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
    /** ビューを選ぶ */
    apply: (view: SidebarView) => select(view.id, view.state),
    /** いまの見え方に名前を付けて保存する（いちばん後ろに足し、選んでいるものにする）。足したビューの ID を返す */
    save: (name: string): string => {
      const id = list.save(name, current);
      remember(id);
      return id;
    },
    rename: list.rename,
    /** いまの見え方で上書きし、選んでいるものにする（ほかのビューを上書きしたあと、⚙ で続けて変えても、次の上書きの先が前に選んだビューに戻らないように） */
    overwrite: (id: string) => {
      list.update(id, current);
      remember(id);
    },
    /**
     * 中身を変える（設定の画面。そのビューを選んでいれば、いまの見え方にも当てる）。
     * 選んだことも覚え直す: 見え方だけから選んでいるとみなしたビューは、変えた中身が最後に選んだビューと同じになると、そちらを選んでいることになり、続きの変更が当たらなくなる
     */
    update: (id: string, state: SidebarViewState) => {
      list.update(id, state);
      if (selected?.id === id) select(id, state);
    },
    remove: list.remove,
    /** ビュー id を target の前・後ろへ動かす（ドラッグ・設定の画面の上下） */
    move: list.move,
  };
}

/** サイドバーのビュー（見出しのタブ・⚙ のポップオーバー・設定の画面で共通）と、いまの見え方・当てる操作 */
export function useSidebarViews() {
  const list = useNamedViews(storage.settings.savedViews, parseSidebarViews);
  const [selectedId] = useSetting(storage.settings.viewSelected);
  return openSidebarViews(list, useSidebarViewState(), selectedId);
}

export type SidebarViews = ReturnType<typeof useSidebarViews>;
