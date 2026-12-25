import assert from "node:assert/strict";
import { test } from "vitest";
import { ancestorsOf, baseName, buildPathTree, compareNames, compareTreeItems, expandHomeWith, extensionOf, isSameFileName, isUnder, joinPath, numberedName, parentPath, pathTaken, remapPrefix, splitExtension, topLevelPaths } from "./path";

test("親・名前・つなぐ・中か・親をたどる", () => {
  assert.equal(parentPath("a/b/c.md"), "a/b");
  assert.equal(parentPath("c.md"), null);
  assert.equal(baseName("a/b/c.md"), "c.md");
  assert.equal(baseName("c.md"), "c.md");
  assert.equal(joinPath("a/b", "c.md"), "a/b/c.md");
  assert.equal(joinPath(null, "c.md"), "c.md");
  assert.equal(joinPath("", "c.md"), "c.md");
  assert.equal(isUnder("a/b", "a"), true);
  assert.equal(isUnder("a", "a"), true);
  assert.equal(isUnder("ab/c", "a"), false);
  assert.equal(isUnder("x", ""), true);
  assert.deepEqual(ancestorsOf("a/b/c.md"), ["a", "a/b"]);
  assert.deepEqual(ancestorsOf("c.md"), []);
});

test("動かしたフォルダの下を付け替え、ほかの中にあるものを除く", () => {
  assert.equal(remapPrefix("a/b/c.md", "a/b", "x"), "x/c.md");
  assert.equal(remapPrefix("a/b", "a/b", "x"), "x");
  assert.equal(remapPrefix("a/bc", "a/b", "x"), "a/bc");
  assert.deepEqual(topLevelPaths(["a", "a/b", "ab", "c/d", "c"]), ["a", "ab", "c"]);
});

test("buildPathTree: 途中のフォルダも出し、フォルダを先に名前の順（数は数として）", () => {
  const tree = buildPathTree([
    { path: "b/file10.md", dir: false },
    { path: "b/file2.md", dir: false },
    { path: "a.md", dir: false },
    { path: "empty", dir: true },
    { path: "B.md", dir: false },
  ]);
  const show = (nodes: typeof tree): unknown[] => nodes.map((n) => (n.dir ? { [n.path]: show(n.children) } : n.path));
  assert.deepEqual(show(tree), [{ b: ["b/file2.md", "b/file10.md"] }, { empty: [] }, "a.md", "B.md"]);
});

test("compareNames: 大文字・小文字を区別せず、数は数として比べる", () => {
  assert.deepEqual(["手順10.md", "b.md", "手順2.md", "A.md"].sort(compareNames), ["A.md", "b.md", "手順2.md", "手順10.md"]);
});

test("compareTreeItems: フォルダを先に、名前の順", () => {
  const items = [
    { name: "b.md", dir: false },
    { name: "z", dir: true },
    { name: "A.md", dir: false },
    { name: "手順10", dir: true },
    { name: "手順2", dir: true },
  ];
  assert.deepEqual(items.sort(compareTreeItems).map((i) => i.name), ["z", "手順2", "手順10", "A.md", "b.md"]);
});

test("expandHomeWith: ~ と ~/… だけを展開する", () => {
  assert.equal(expandHomeWith("~", "/Users/me"), "/Users/me");
  assert.equal(expandHomeWith("~/.ssh/id", "/Users/me"), "/Users/me/.ssh/id");
  assert.equal(expandHomeWith("~/.ssh/id", "/Users/me/"), "/Users/me/.ssh/id");
  assert.equal(expandHomeWith("/keys/a.pem", "/Users/me"), "/keys/a.pem");
  assert.equal(expandHomeWith("~other/a", "/Users/me"), "~other/a");
});

test("extensionOf: 最後の部分の最後の「.」のあと（小文字）。拡張子のない名前・先頭の「.」だけの名前は null", () => {
  assert.equal(extensionOf("a/b/図.PNG"), "png");
  assert.equal(extensionOf("a.tar.gz"), "gz");
  assert.equal(extensionOf(".隠し.md"), "md");
  assert.equal(extensionOf("末尾が点."), "");
  for (const rel of ["Makefile", ".env", "a/.md", "v1.png/README"]) assert.equal(extensionOf(rel), null, rel);
});

test("splitExtension: 最後の「.」で分ける。拡張子のない名前・先頭の「.」だけの名前は拡張子なし", () => {
  assert.deepEqual(splitExtension("a.tar.gz"), ["a.tar", ".gz"]);
  assert.deepEqual(splitExtension("設計.MD"), ["設計", ".MD"]);
  assert.deepEqual(splitExtension("Makefile"), ["Makefile", ""]);
  assert.deepEqual(splitExtension(".env"), [".env", ""]);
  assert.deepEqual(splitExtension("末尾が点."), ["末尾が点", "."]);
});

test("numberedName: 拡張子の前に番号を付け、重ならない名前にする", () => {
  assert.equal(numberedName("a.txt", () => false), "a 2.txt");
  const taken = new Set(["a 2.txt", "a 3.txt"]);
  assert.equal(numberedName("a.txt", (n) => taken.has(n)), "a 4.txt");
  assert.equal(numberedName("dir", () => false), "dir 2");
  assert.equal(numberedName(".env", () => false), ".env 2");
  assert.equal(numberedName("a.tar.gz", () => false), "a.tar 2.gz");
});

test("isSameFileName: 大文字・小文字と、濁点の分け方の違いだけなら同じ名前", () => {
  assert.ok(isSameFileName("デザインA".normalize("NFD"), "デザインa"));
  assert.ok(!isSameFileName("テザイン", "デザイン"));
});

test("pathTaken: 同じフォルダの同じ名前（拡張子まで。大文字・小文字は区別しない）だけを重なりとみなす", () => {
  const entries = [{ path: "設計" }, { path: "設計/DB.md" }, { path: "計画.md" }];
  assert.ok(pathTaken(entries, "設計/db.md"));
  assert.ok(pathTaken(entries, "設計"));
  assert.ok(!pathTaken(entries, "設計/DB.html"));
  assert.ok(!pathTaken(entries, "DB.md"));
  assert.ok(!pathTaken(entries, "計画"));
  // 名前を変える元は数えない（大文字・小文字だけの変更）
  assert.ok(!pathTaken(entries, "設計/db.md", "設計/DB.md"));
});
