import assert from "node:assert/strict";
import { test } from "vitest";
import type { KeyInput } from "@/foundation/ui/lib/keys";
import { flattenTree, guideLevels, subtreeEnds, treeKeyAction, treeKeyMove, type TreeNode } from "./tree";

const roots: TreeNode<string>[] = [
  { key: "a", children: [{ key: "a/x" }, { key: "a/y", children: "lazy" }] },
  { key: "b", children: [] },
  { key: "c" },
];
const openOf = (...keys: string[]) => ({ isOpen: (k: string) => keys.includes(k) });

test("flattenTree: 開いたフォルダの中だけを段と親つきで並べ、children のある行は開閉できる", () => {
  assert.deepEqual(
    flattenTree(roots, openOf()).map((r) => [r.key, r.depth, r.parent, r.hasChildren, r.open]),
    [
      ["a", 0, null, true, false],
      ["b", 0, null, true, false],
      ["c", 0, null, false, false],
    ],
  );
  // "lazy" の子は開いても行がない（読み込んだら children を渡し直す）
  assert.deepEqual(
    flattenTree(roots, openOf("a", "a/y")).map((r) => [r.key, r.depth, r.parent, r.open]),
    [
      ["a", 0, null, true],
      ["a/x", 1, "a", false],
      ["a/y", 1, "a", true],
      ["b", 0, null, false],
      ["c", 0, null, false],
    ],
  );
});

/** キーの知らせ（書いたものだけ押している） */
const key = (k: string, mods: Partial<KeyInput> = {}): KeyInput => ({ key: k, code: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods });

test("treeKeyAction: 既定のキー（↑↓・Home / End・→ / ←・Space・Enter）を木の動作に読み、ほかのキーは読まない", () => {
  const keys = ["ArrowDown", "ArrowUp", "Home", "End", "ArrowRight", "ArrowLeft", " ", "Enter"];
  assert.deepEqual(
    keys.map((k) => treeKeyAction(key(k))),
    ["next", "previous", "first", "last", "expand", "collapse", "open", "rename"],
  );
  assert.equal(treeKeyAction(key("x")), null);
});

test("treeKeyAction: 修飾キーを添えたキー・日本語入力の変換中のキー（変換を確定する Enter）は読まない", () => {
  assert.equal(treeKeyAction(key("ArrowDown", { metaKey: true })), null);
  assert.equal(treeKeyAction(key("ArrowDown", { altKey: true })), null);
  assert.equal(treeKeyAction(key("ArrowDown", { shiftKey: true })), null);
  assert.equal(treeKeyAction({ ...key("Enter"), isComposing: true }), null);
  assert.equal(treeKeyAction({ ...key("Enter"), keyCode: 229 }), null);
});

test("treeKeyMove: 次・前は端で回り込み、先頭・最後へ移れる", () => {
  const rows = flattenTree(roots, openOf("a"));
  assert.deepEqual(treeKeyMove(rows, "c", "next"), { type: "focus", key: "a" });
  assert.deepEqual(treeKeyMove(rows, "a", "previous"), { type: "focus", key: "c" });
  assert.deepEqual(treeKeyMove(rows, null, "next"), { type: "focus", key: "a" });
  assert.deepEqual(treeKeyMove(rows, "a/x", "last"), { type: "focus", key: "c" });
  assert.deepEqual(treeKeyMove(rows, "c", "first"), { type: "focus", key: "a" });
});

test("treeKeyMove: expand で開く・開いていれば最初の子へ、collapse で閉じる・閉じていれば親へ", () => {
  assert.deepEqual(treeKeyMove(flattenTree(roots, openOf()), "a", "expand"), { type: "open", key: "a" });
  const rows = flattenTree(roots, openOf("a", "b"));
  assert.deepEqual(treeKeyMove(rows, "a", "expand"), { type: "focus", key: "a/x" });
  // 中が空のフォルダ・子のない行は expand で動かない
  assert.equal(treeKeyMove(rows, "b", "expand"), null);
  assert.equal(treeKeyMove(rows, "c", "expand"), null);
  assert.deepEqual(treeKeyMove(rows, "a", "collapse"), { type: "close", key: "a" });
  assert.deepEqual(treeKeyMove(rows, "a/x", "collapse"), { type: "focus", key: "a" });
  assert.equal(treeKeyMove(rows, "c", "collapse"), null);
});

test("treeKeyMove: open で開く・rename で名前の変更（行を選んでいなければ動かない）", () => {
  const rows = flattenTree(roots, openOf());
  assert.deepEqual(treeKeyMove(rows, "c", "open"), { type: "activate", key: "c" });
  assert.deepEqual(treeKeyMove(rows, "c", "rename"), { type: "rename", key: "c" });
  assert.equal(treeKeyMove(rows, null, "rename"), null);
  assert.equal(treeKeyMove(rows, null, "open"), null);
});

const deep: TreeNode<string>[] = [{ key: "a", children: [{ key: "a/b", children: [{ key: "a/b/c" }] }, { key: "a/d" }] }, { key: "e" }];

test("guideLevels: 選んだ行の親の段（中身の見える開いたフォルダなら中身の段）を、その段の中の行に付ける", () => {
  const rows = flattenTree(deep, openOf("a", "a/b"));
  // a, a/b, a/b/c, a/d, e
  assert.deepEqual(guideLevels(rows, (k) => k === "a/b/c"), [null, null, 1, null, null]);
  assert.deepEqual(guideLevels(rows, (k) => k === "a/d"), [null, 0, 0, 0, null]);
  // 開いたフォルダを選べば、その中身の段
  assert.deepEqual(guideLevels(rows, (k) => k === "a/b"), [null, null, 1, null, null]);
  // いちばん上の段の行・閉じたフォルダは親の段がない
  assert.deepEqual(guideLevels(flattenTree(deep, openOf()), (k) => k === "a"), [null, null]);
});

test("subtreeEnds: 中身の見える開いたフォルダの行だけ、中身の最後の行の位置", () => {
  assert.deepEqual(subtreeEnds(flattenTree(deep, openOf("a", "a/b"))), [3, 2, null, null, null]);
  assert.deepEqual(subtreeEnds(flattenTree(roots, openOf("a", "b"))), [2, null, null, null, null]);
});
