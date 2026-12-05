// 木の行の組み立てとキーの動き（純粋。描くのは TreeView・状態は useTree）
import { matchKeyOf } from "@/foundation/ui/commands";
import type { KeyInput } from "@/foundation/ui/lib/keys";
import { itemKeys, treeKeys } from "@/foundation/ui/kit/keys";
import { stepIndex } from "./useRovingList";

/** 木の 1 つ。children があればフォルダのように開閉できる（"lazy" は開いたときに子を読み込む） */
export interface TreeNode<K> {
  key: K;
  children?: readonly TreeNode<K>[] | "lazy";
}

/** 描く 1 行（開いているフォルダの中だけを、上から順に並べたもの） */
export interface TreeRow<K, N extends TreeNode<K> = TreeNode<K>> {
  key: K;
  node: N;
  depth: number;
  parent: K | null;
  hasChildren: boolean;
  open: boolean;
}

/** 開閉の覚え（useFolds の戻り値をそのまま渡せる） */
export interface OpenState<K> {
  isOpen(key: K): boolean;
  set(key: K, open: boolean): void;
}

/** 開いているフォルダの中だけを行に並べる */
export function flattenTree<K, N extends TreeNode<K>>(roots: readonly N[], open: Pick<OpenState<K>, "isOpen">): TreeRow<K, N>[] {
  const rows: TreeRow<K, N>[] = [];
  const walk = (nodes: readonly N[], depth: number, parent: K | null) => {
    for (const node of nodes) {
      const hasChildren = node.children !== undefined;
      const isOpen = hasChildren && open.isOpen(node.key);
      rows.push({ key: node.key, node, depth, parent, hasChildren, open: isOpen });
      if (isOpen && Array.isArray(node.children)) walk(node.children as readonly N[], depth + 1, node.key);
    }
  };
  walk(roots, 0, null);
  return rows;
}

/** キーで起きること: ピントを移す・開く・閉じる・開く（ファイルなど）・名前を変え始める */
export interface TreeMove<K> {
  type: "focus" | "open" | "close" | "activate" | "rename";
  key: K;
}

/**
 * 木のキーの動作と、そのキーの宣言（kit/keys.ts）。開く（Space）・名前を変える（Enter）は、一覧の物と同じ項目を読む（Finder と同じ決まり）
 */
const TREE_KEYS = {
  next: treeKeys.next,
  previous: treeKeys.previous,
  first: treeKeys.first,
  last: treeKeys.last,
  expand: treeKeys.expand,
  collapse: treeKeys.collapse,
  open: itemKeys.open,
  rename: itemKeys.rename,
};
export type TreeKeyAction = keyof typeof TREE_KEYS;
const TREE_KEY_ACTIONS = Object.keys(TREE_KEYS) as TreeKeyAction[];

/** 押したキーの木の動作（どれでもないキー・日本語入力の変換中のキーは null。同じキーがいくつかの動作にあれば上に書いたもの） */
export function treeKeyAction(e: KeyInput): TreeKeyAction | null {
  return TREE_KEY_ACTIONS.find((action) => matchKeyOf(e, TREE_KEYS[action])) ?? null;
}

/**
 * 木のキーの動作で起きること: next / previous で行を移る（端では回り込む）・first / last で先頭・最後・expand で開く（開いていれば最初の子へ）・
 * collapse で閉じる（閉じていれば親へ）・open で開く・rename で名前を変え始める。動かないときは null
 */
export function treeKeyMove<K>(rows: readonly TreeRow<K, TreeNode<K>>[], focused: K | null, action: TreeKeyAction): TreeMove<K> | null {
  const index = rows.findIndex((r) => r.key === focused);
  const row = rows[index] as TreeRow<K> | undefined;
  const focus = (target: TreeRow<K> | undefined): TreeMove<K> | null => (target ? { type: "focus", key: target.key } : null);
  switch (action) {
    case "next":
    case "previous":
      return focus(rows[stepIndex(index, action === "next" ? 1 : -1, rows.length)]);
    case "first":
      return focus(rows[0]);
    case "last":
      return focus(rows[rows.length - 1]);
    case "expand":
      if (!row?.hasChildren) return null;
      if (!row.open) return { type: "open", key: row.key };
      return rows[index + 1]?.parent === row.key ? focus(rows[index + 1]) : null;
    case "collapse":
      if (!row) return null;
      if (row.open) return { type: "close", key: row.key };
      return row.parent === null ? null : focus(rows.find((r) => r.key === row.parent));
    case "open":
      return row ? { type: "activate", key: row.key } : null;
    case "rename":
      return row ? { type: "rename", key: row.key } : null;
  }
}

/**
 * 縦の線を濃くする段（行ごと。なければ null）: active な行（選んだ・ピントのある行）の親の段、その行が中身の見える開いたフォルダなら中身の段。
 * 行が入っているそうした段のうち、いちばん深いもの（線は段の親のフォルダの開閉の矢印の下）
 */
export function guideLevels<K>(rows: readonly TreeRow<K, TreeNode<K>>[], active: (key: K) => boolean): (number | null)[] {
  const groups = new Set<K>();
  rows.forEach((row, i) => {
    if (!active(row.key)) return;
    const group = row.open && rows[i + 1]?.parent === row.key ? row.key : row.parent;
    if (group !== null) groups.add(group);
  });
  const ancestors: K[] = [];
  return rows.map((row) => {
    ancestors.length = row.depth;
    const level = ancestors.findLastIndex((key) => groups.has(key));
    ancestors.push(row.key);
    return level < 0 ? null : level;
  });
}

/** 開いたフォルダの行（中身が見えるもの）の、中身の最後の行の位置（行を上に貼り付けるときの下の限り。ほかの行は null） */
export function subtreeEnds<K>(rows: readonly TreeRow<K, TreeNode<K>>[]): (number | null)[] {
  return rows.map((row, i) => {
    if (!row.open || rows[i + 1]?.parent !== row.key) return null;
    let end = i + 1;
    while (end + 1 < rows.length && rows[end + 1].depth > row.depth) end++;
    return end;
  });
}
