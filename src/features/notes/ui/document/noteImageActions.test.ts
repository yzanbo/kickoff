import assert from "node:assert/strict";
import { test } from "vitest";
import { imageMarkup } from "./noteImageActions";
import { noteMarkdownParser } from "./noteMarkdown";
import { imageSources } from "./noteLinks";
import { noteLinkTarget } from "./noteLinkTarget";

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
