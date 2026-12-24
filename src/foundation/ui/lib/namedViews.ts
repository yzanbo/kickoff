// 名前を付けた見え方（ビュー）の一覧の読み方と操作（純粋な関数）。サイドバーのビューとボードの保存したビューで共通で、どちらも hooks/useNamedViews.ts を通して使う。
// 見え方そのものの形・読み方・比べ方は、それぞれの側に置く（サイドバーは viewFields.ts、ボードは layout.ts と savedViews.ts）

import { moveInList, type DropSide } from "./moveInList";

/** 名前を付けた見え方 1 つ（state はビューの種類ごとの形） */
export interface NamedView<S = unknown> {
  id: string;
  name: string;
  state: S;
}

/** 保存してある見え方の中身（読む前の形） */
type StoredState = Readonly<Record<string, unknown>>;
type StoredList = readonly NamedView<StoredState>[];

/** 保存してある一覧から、中身の読めるビューを取り出す（parseState は、読めなければ undefined） */
export function parseNamedViews<S>(list: readonly NamedView[], parseState: (state: unknown) => S | undefined): NamedView<S>[] {
  return list.flatMap((v) => {
    const state = parseState(v.state);
    return state === undefined ? [] : [{ id: v.id, name: v.name, state }];
  });
}

/**
 * 保存してある一覧から、画面に出すビューと一覧の操作を作る（parse は一覧の読み方）。change には「いまの一覧 → 新しい一覧」を渡す。
 * 読めないビューは views に出ないが、どの操作のあとも、渡された一覧に残る
 */
export function openViewList<S extends StoredState>(stored: StoredList, parse: (list: StoredList) => NamedView<S>[], change: (edit: (list: StoredList) => StoredList) => void) {
  const patch = (id: string, part: Partial<NamedView<StoredState>>) => change((list) => list.map((v) => (v.id === id ? { ...v, ...part } : v)));
  return {
    views: parse(stored),
    /** 名前を付けて、いちばん後ろに足す。足したビューの ID を返す */
    save: (name: string, state: S): string => {
      const id = crypto.randomUUID();
      change((list) => [...list, { id, name, state }]);
      return id;
    },
    rename: (id: string, name: string) => patch(id, { name }),
    /** 見え方を変える（上書き・設定の画面の中身の変更） */
    update: (id: string, state: S) => patch(id, { state }),
    remove: (id: string) => change((list) => list.filter((v) => v.id !== id)),
    /** ビュー id を target の前（before）・後ろ（after）へ動かす（どちらかがない・並びが変わらなければそのまま） */
    move: (id: string, target: string, side: DropSide) =>
      change((list) => {
        const item = list.find((v) => v.id === id);
        const to = list.find((v) => v.id === target);
        return (item && to && moveInList(list, item, to, side)) || list;
      }),
  };
}

/**
 * いまの見え方に合うビュー（選択中の印）。合うもの（fits）がいくつもあれば、最後に選んだもの（selectedId）、それが合わなければ中身まで同じもの（exact）、なければいちばん前
 * （いまの見え方のまま足して選んだビューが、前からある同じ見え方のビューに負けないように）。exact は、中身が違っても合うとみなすことのある種類だけ渡す
 */
export function activeViewOf<V extends NamedView>(views: readonly V[], selectedId: string, fits: (view: V) => boolean, exact: (view: V) => boolean = fits): V | undefined {
  const fitting = views.filter(fits);
  return fitting.find((v) => v.id === selectedId) ?? fitting.find(exact) ?? fitting[0];
}

/** 名前を比べる形（前後の空白・全角半角・大文字小文字の違いは同じ名前とみなす） */
const nameKey = (name: string) => name.trim().normalize("NFKC").toLowerCase();

/** いまの見え方と同じビューがもうあるときの文（今のビューを新規保存を押せなくした理由。サイドバー・ボードで共通） */
export const sameViewExistsText = (name: string) => `いまの見え方と同じビュー「${name}」がすでにあります`;

/**
 * その名前を付けられない理由（付けられるなら null）。同じ一覧に同じ名前は付けられない（調べるのは画面に出ているビューだけ）。
 * exceptId は名前を変えるビュー自身（除いて比べる）、same は同じ見え方のビュー（新しく保存するときだけ渡す）
 */
export function viewNameRefusal(views: readonly NamedView[], name: string, { exceptId, same }: { exceptId?: string; same?: NamedView } = {}): string | null {
  if (views.some((v) => v.id !== exceptId && nameKey(v.name) === nameKey(name))) return `「${name}」というビューはもうあります`;
  return same ? sameViewExistsText(same.name) : null;
}
