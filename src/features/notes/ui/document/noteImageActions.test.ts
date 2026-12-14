import assert from "node:assert/strict";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { test } from "vitest";
import { imageChange, imageMarkup } from "./noteImageActions";
import { NOTE_MARKDOWN_EXTENSIONS, noteMarkdownParser } from "./noteMarkdown";
import { imageSources } from "./noteLinks";
import { noteLinkTarget } from "./noteLinkTarget";
import { docText, tablesOf } from "./noteDoc";
import { bodyRows, rowCells } from "./tableModel";

test("Markdownの本文を読み直すと書類と同じ階層の元の画像に戻る", () => {
  const path = "調査/図 (1)#50%?.png";
  const text = imageMarkup(path, "markdown");
  const sources = imageSources(noteMarkdownParser.parse(text), text);
  assert.deepEqual(sources, ["./%E5%9B%B3%20%281%29%2350%25%3F.png"]);
  assert.deepEqual(noteLinkTarget(sources[0]!, "調査/メモ.md"), { kind: "file", path });
});

test("HTMLでも保存後の名前だけを使い、引用符が属性に入り込まない", () => {
  assert.equal(imageMarkup('調査/a"b 2.jpg', "html"), '<img src="./a%22b%202.jpg" alt="">');
});

test("Markdownのソースのセルに複数の画像を入れても、行と既存のセルを保つ", () => {
  const doc = "| a | b |\n|---|---|\n| x | y |";
  const before = EditorState.create({ doc, extensions: markdown({ base: markdownLanguage, extensions: NOTE_MARKDOWN_EXTENSIONS }) });
  const at = doc.indexOf("x");
  const after = before.update({ changes: imageChange(before, { from: at, to: at }, ["1.png", "2.png"], "markdown", false) }).state;
  const rows = bodyRows(tablesOf(after)[0]);
  assert.deepEqual(rows.map((row) => rowCells(docText(after), row).map(({ from, to }) => after.sliceDoc(from, to))), [
    ["a", "b"],
    ["![](./1.png) ![](./2.png)x", "y"],
  ]);
});

test("プレビューのセルには画像を改行なしで入れる", () => {
  const state = EditorState.create({ doc: "元の文" });
  assert.equal(imageChange(state, { from: 0, to: 0 }, ["1.png", "2.png"], "markdown", true).insert, "![](./1.png) ![](./2.png)");
});
