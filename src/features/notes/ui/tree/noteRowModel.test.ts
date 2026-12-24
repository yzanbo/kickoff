import { test } from "vitest";
import assert from "node:assert/strict";
import type { TreeNode } from "@/foundation/ui/kit/list/treeModel";
import { creatableFolder, fixedReasonOf, noteIconName, noteMenuPlan } from "./noteRowModel";

const node = (path: string, dir = false): TreeNode => ({ name: path.slice(path.lastIndexOf("/") + 1), path, dir, ignored: false, children: [] });
/** 守るフォルダのない一覧 */
const free = fixedReasonOf([]);

test("noteIconName: 同じ種類は同じアイコンの名前にし、文字のファイルは名前のまま", () => {
  assert.equal(noteIconName("図.PNG"), "image.png");
  assert.equal(noteIconName("ロゴ.svg"), "image.png");
  assert.equal(noteIconName("録音.ogg"), "audio.mp3");
  assert.equal(noteIconName("仕様.pdf"), "document.pdf");
  assert.equal(noteIconName("README.md"), "note.md");
  assert.equal(noteIconName("表.tsv"), "table.csv");
  assert.equal(noteIconName("設定.json"), "設定.json");
  assert.equal(noteIconName(".env"), ".env");
  assert.equal(noteIconName("LICENSE"), "LICENSE");
});

test("noteIconName: クイックルックの iWork は近い Office のアイコン、ほかは名前のまま", () => {
  assert.equal(noteIconName("発表.key"), "slides.pptx");
  assert.equal(noteIconName("文書.pages"), "document.docx");
  assert.equal(noteIconName("表.Numbers"), "sheet.xlsx");
  assert.equal(noteIconName("古い.doc"), "古い.doc");
});

test("noteMenuPlan: ふつうのファイル・フォルダ・空いている所", () => {
  assert.deepEqual(noteMenuPlan({ node: node("a/メモ.md"), many: null }, free), { open: ["a/メモ.md"], create: false, rename: true, edit: [{ path: "a/メモ.md", dir: false }], fixed: null });
  assert.deepEqual(noteMenuPlan({ node: node("a", true), many: null }, free), { open: [], create: true, rename: true, edit: [{ path: "a", dir: true }], fixed: null });
  assert.deepEqual(noteMenuPlan({ node: null, many: null }, free), { open: [], create: true, rename: false, edit: [], fixed: null });
});

test("noteMenuPlan: 隠しファイルは開くだけ、隠しフォルダは何も作らない・変えない", () => {
  assert.deepEqual(noteMenuPlan({ node: node("a/.DS_Store"), many: null }, free), { open: ["a/.DS_Store"], create: false, rename: false, edit: [], fixed: null });
  assert.deepEqual(noteMenuPlan({ node: node(".git", true), many: null }, free), { open: [], create: false, rename: false, edit: [], fixed: null });
});

test("noteMenuPlan: いくつも選んだら、開くのはファイル、動かす・ゴミ箱は隠しファイルを除く", () => {
  const many = [
    { path: "a", dir: true },
    { path: "b.md", dir: false },
    { path: ".env", dir: false },
    { path: ".git", dir: true },
  ];
  assert.deepEqual(noteMenuPlan({ node: node("b.md"), many }, free), {
    open: ["b.md", ".env"],
    create: false,
    rename: false,
    edit: [
      { path: "a", dir: true },
      { path: "b.md", dir: false },
    ],
    fixed: null,
  });
});

test("creatableFolder: 隠しフォルダの中には作らず、その外の近いフォルダにする", () => {
  assert.equal(creatableFolder("a/b"), "a/b");
  assert.equal(creatableFolder(""), "");
  assert.equal(creatableFolder(".git"), "");
  assert.equal(creatableFolder("a/.cache"), "a");
});

test("noteMenuPlan: 守るフォルダは項目を残したまま理由を付け、いくつも選んだときは動かす・ゴミ箱から除く（中のものは守らない）", () => {
  const fixedOf = fixedReasonOf([{ path: "_箱", reason: "箱は動かせません" }]);
  assert.deepEqual(noteMenuPlan({ node: node("_箱", true), many: null }, fixedOf), { open: [], create: true, rename: true, edit: [{ path: "_箱", dir: true }], fixed: "箱は動かせません" });
  assert.equal(noteMenuPlan({ node: node("_箱/a.md"), many: null }, fixedOf).fixed, null);
  const many = [
    { path: "_箱", dir: true },
    { path: "b.md", dir: false },
  ];
  assert.deepEqual(noteMenuPlan({ node: node("b.md"), many }, fixedOf).edit, [{ path: "b.md", dir: false }]);
});

test("fixedReasonOf: 大文字・小文字と濁点の分け方だけの違いは同じフォルダとみなし、一覧が届くまでは守らない", () => {
  const fixedOf = fixedReasonOf([{ path: "_Box/ガ", reason: "理由" }]);
  assert.equal(fixedOf("_box/ガ".normalize("NFD")), "理由");
  assert.equal(fixedOf("_box"), null);
  assert.equal(fixedReasonOf(undefined)("_Box/ガ"), null);
});
