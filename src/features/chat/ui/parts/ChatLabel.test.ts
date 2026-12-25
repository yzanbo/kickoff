import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";
import { DraftLabel } from "./ChatLabel";

test("DraftLabel: 送るとつなぐタスクのある下書きは、チャットの行と同じ 4 桁の番号を名前の前に付ける。なければ名前だけ", () => {
  const html = (task: { number: number } | null) => renderToStaticMarkup(createElement(DraftLabel, { name: "画面の案", task }));
  assert.equal(html({ number: 63 }), '<span class="chat-label"><span class="chat-task-number">0063</span><span class="chat-label-name">画面の案</span></span>');
  assert.equal(html(null), "画面の案");
});
