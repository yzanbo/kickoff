import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { test } from "vitest";
import { openUnsaved as open } from "@/foundation/ui/testing/openUnsaved";
import { dirtyUnder, flushDrafts, hasUnsaved, useUnsaved, type UnsavedEntry } from "./unsaved";

test("flushDrafts: 書きかけを残す文書（flush を持つもの）だけに頼む", () => {
  const flushed: string[] = [];
  open({ key: "note", flush: () => flushed.push("note") });
  open({ key: "file" });
  flushDrafts();
  assert.deepEqual(flushed, ["note"]);
});

test("useUnsaved: 開いている文書のうち当てはまるものを読む", () => {
  open({ key: "a", surface: "notes" });
  open({ key: "b", surface: "files" });
  const Probe = () => useUnsaved((e) => e.surface === "notes").map((e) => e.key).join(",");
  assert.equal(renderToString(createElement(Probe)), "a");
});

test("dirtyUnder: 置き場所を問わず、その作業場所のファイル・フォルダの中の書きかけのあるファイルを返す（別の画面の欄のファイルも数える）", () => {
  open({ key: "1::src/a.ts", surface: "files", file: { root: "1:", path: "src/a.ts" } });
  open({ key: "1::src/b.ts", surface: "side", dirty: () => true, file: { root: "1:", path: "src/b.ts" } });
  open({ key: "1:/wt:src/c.ts", surface: "files", dirty: () => true, file: { root: "1:/wt", path: "src/c.ts" } });
  assert.equal(dirtyUnder("1:", ["src"]), "src/b.ts");
  assert.equal(dirtyUnder("1:", ["src/a.ts", "src/b.ts"]), "src/b.ts");
  assert.equal(dirtyUnder("1:", ["src/a.ts"]), null);
  assert.equal(dirtyUnder("1:", ["docs"]), null);
  assert.equal(dirtyUnder("1:/wt", [""]), "src/c.ts");
});

test("hasUnsaved: 置いたタブ（tab）で引き、書きかけのあるものだけを数える", () => {
  let dirty = false;
  open({ key: "1::a.ts", tab: "files:1\npfile:1:a.ts", dirty: () => dirty });
  const inTab = (e: UnsavedEntry) => e.tab === "files:1\npfile:1:a.ts";
  assert.equal(hasUnsaved(inTab), false);
  dirty = true;
  assert.equal(hasUnsaved(inTab), true);
  assert.equal(hasUnsaved((e) => e.tab === "files:1\npfile:1:b.ts"), false);
});
