import assert from "node:assert/strict";
import { test } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Element } from "hast";
import { Markdown } from "./Markdown";
import { detailsKeyOf, MarkdownOpenStateContext } from "./markdownOpenState";

/** 読み取りが作るのと同じ文を持つ details の木（見出しと本文の段落） */
const toDetailsNode = (summary: string, body: string): Element => ({
  type: "element",
  tagName: "details",
  properties: {},
  children: [
    { type: "element", tagName: "summary", properties: {}, children: [{ type: "text", value: summary }] },
    { type: "text", value: "\n" },
    { type: "element", tagName: "p", properties: {}, children: [{ type: "text", value: body }] },
    { type: "text", value: "\n" },
  ],
});

const html = (text: string) => renderToStaticMarkup(createElement(Markdown, null, text));

test("たたむ部分: 閉じている間は中身を画面に置かない（選んだ部分の Markdown・検索・画像の読み込みに入らない）", () => {
  const closed = html("<details>\n<summary>題</summary>\n\n秘密の**本文**\n\n<img src=\"https://example.com/a.png\">\n\n</details>");
  assert.match(closed, /<details class="md-html"><summary class="md-html">題<\/summary><\/details>/);
  assert.doesNotMatch(closed, /秘密|<img/);
  // open なら初めから開いて中身を描く（中の Markdown も描く）
  const open = html("<details open>\n<summary>題</summary>\n\n秘密の**本文**\n\n</details>");
  assert.match(open, /<details class="md-html" open=""><summary class="md-html">題<\/summary>[\s\S]*<p>秘密の<strong>本文<\/strong><\/p>/);
});

test("たたむ部分: summary がない・空なら「詳細」と出す。ontoggle などの属性は付けない", () => {
  assert.match(html("<details>\n\n本文\n\n</details>"), /<details class="md-html"><summary class="md-html">詳細<\/summary><\/details>/);
  assert.match(html("<details><summary> </summary>x</details>"), /<summary class="md-html">詳細<\/summary>/);
  assert.match(html('<details ontoggle="alert(1)"><summary onclick="x">題</summary>x</details>'), /^<div class="markdown"><details class="md-html"><summary class="md-html">題<\/summary><\/details><\/div>$/);
  // 2 つ目の summary・details の外の summary は文字のまま
  assert.match(html("<details open><summary>a</summary><summary>b</summary></details>"), /&lt;summary&gt;b&lt;\/summary&gt;/);
  assert.match(html("<summary>外</summary>"), /&lt;summary&gt;外&lt;\/summary&gt;/);
});

test("たたむ部分: 開閉を覚える所を渡せば、既定から変えたかを読んで戻す（作り直しても開閉が残る）", () => {
  const toggled = new Set<string>();
  const asked: string[] = [];
  const store = {
    toggled: (key: string) => (asked.push(key), toggled.has(key)),
    setToggled: (key: string, on: boolean) => void (on ? toggled.add(key) : toggled.delete(key)),
  };
  const text = "前の段落\n\n<details>\n<summary>題</summary>\n\n本文\n\n</details>";
  const withStore = () => renderToStaticMarkup(createElement(MarkdownOpenStateContext.Provider, { value: store }, createElement(Markdown, null, text)));
  assert.doesNotMatch(withStore(), /本文/);
  // 2 つ目のブロック（番号 1）のたたみとして問い合わせる
  assert.equal(asked.length, 1);
  assert.match(asked[0], /^1:/);
  // 既定から変えた（開いた）と覚えていれば、作り直したときに開いて描く
  toggled.add(asked[0]);
  assert.match(withStore(), /<details class="md-html" open="">[\s\S]*本文/);
});

test("たたむ部分の見分けは、ブロックの番号と中の文で決まる", () => {
  const a = toDetailsNode("題", "本文");
  assert.equal(detailsKeyOf(0, a), detailsKeyOf(0, toDetailsNode("題", "本文")));
  assert.notEqual(detailsKeyOf(0, a), detailsKeyOf(1, a));
  assert.notEqual(detailsKeyOf(0, a), detailsKeyOf(0, toDetailsNode("題", "別の本文")));
  assert.match(detailsKeyOf(2, undefined), /^2:/);
});
