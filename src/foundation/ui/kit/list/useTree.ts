import { useId, useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from "react";
import { flattenTree, treeKeyAction, treeKeyMove, type OpenState, type TreeNode, type TreeRow } from "./tree";

export interface UseTreeOptions<K, N extends TreeNode<K>> {
  roots: readonly N[];
  /** 開閉の覚え（useFolds をそのまま渡せる） */
  open: OpenState<K>;
  /** 選んでいる行（useMultiSelect の戻り値をそのまま渡せる） */
  selection?: { has(key: K): boolean };
  /** 行を押した・開くキー（Space。ファイルを開く・フォルダを開閉するかは呼ぶ側が決める） */
  onActivate(key: K, e: KeyboardEvent | MouseEvent): void;
  /** 名前を変えるキー（Enter）で名前を変え始める（なければそのキーも onActivate） */
  onRename?(key: K): void;
  /** children が "lazy" の行を開いた */
  onLoadChildren?(key: K): void;
  /** 木の名前（aria-label） */
  label: string;
}

export interface Tree<K, N extends TreeNode<K> = TreeNode<K>> {
  rows: readonly TreeRow<K, N>[];
  focused: K | null;
  setFocused(key: K | null): void;
  /** 開く・閉じる（"lazy" の子は開いたときに読み込む） */
  setOpen(key: K, open: boolean): void;
  selection: { has(key: K): boolean } | undefined;
  containerProps: {
    role: "tree";
    "aria-label": string;
    "aria-activedescendant"?: string;
    tabIndex: 0;
    onKeyDown(e: KeyboardEvent): void;
    onFocus(e: FocusEvent): void;
  };
  rowProps(key: K): { id: string; role: "treeitem"; "aria-level": number; "aria-expanded"?: boolean; "aria-selected": boolean; onClick(e: MouseEvent): void };
}

/**
 * 木の状態と操作: 開いているフォルダの中だけを行に並べ、木そのものにピントを置いたまま行を移る（aria-activedescendant）。
 * キーは kit/keys の treeKeys・itemKeys の宣言（↑↓・Home / End・→ で開く / 子へ・← で閉じる / 親へ・Space で開く・Enter で名前の変更）を treeKeyAction で読み、
 * 木そのものにピントがあるときだけ受ける（行の中の名前の欄・ボタンのキーはその部品のもの）。木に入ったときは選んでいる行（なければ先頭）にピントを置く
 */
export function useTree<K, N extends TreeNode<K>>(o: UseTreeOptions<K, N>): Tree<K, N> {
  const rows = flattenTree<K, N>(o.roots, o.open);
  const [focused, setFocused] = useState<K | null>(null);
  const baseId = useId();
  const indexOf = new Map(rows.map((r, i) => [r.key, i]));
  const rowOf = (key: K | null) => (key === null ? undefined : rows[indexOf.get(key) ?? -1]);
  const idOf = (key: K) => `${baseId}-${indexOf.get(key) ?? -1}`;
  const setOpen = (key: K, open: boolean) => {
    o.open.set(key, open);
    if (open && rowOf(key)?.node.children === "lazy") o.onLoadChildren?.(key);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    const action = treeKeyAction(e);
    const move = action && treeKeyMove(rows, focused, action);
    if (!move) return;
    e.preventDefault();
    if (move.type === "focus") setFocused(move.key);
    else if (move.type === "open" || move.type === "close") setOpen(move.key, move.type === "open");
    else if (move.type === "rename" && o.onRename) o.onRename(move.key);
    else o.onActivate(move.key, e);
  };
  const focusedRow = rowOf(focused) ? focused : null;
  const onFocus = (e: FocusEvent) => {
    if (e.target !== e.currentTarget || focusedRow !== null || rows.length === 0) return;
    setFocused((rows.find((r) => o.selection?.has(r.key)) ?? rows[0]).key);
  };
  return {
    rows,
    focused: focusedRow,
    setFocused,
    setOpen,
    selection: o.selection,
    containerProps: { role: "tree", "aria-label": o.label, "aria-activedescendant": focusedRow === null ? undefined : idOf(focusedRow), tabIndex: 0, onKeyDown, onFocus },
    rowProps: (key) => {
      const row = rowOf(key);
      return {
        id: idOf(key),
        role: "treeitem",
        "aria-level": (row?.depth ?? 0) + 1,
        "aria-expanded": row?.hasChildren ? row.open : undefined,
        "aria-selected": o.selection?.has(key) ?? key === focusedRow,
        onClick: (e) => {
          setFocused(key);
          o.onActivate(key, e);
        },
      };
    },
  };
}
