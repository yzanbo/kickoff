import assert from "node:assert/strict";
import { test } from "vitest";
import { chatLabelParts } from "@shared/chat/chatLabel";
import { UNTITLED_CHAT_TITLE } from "@shared/chat/types";
import { chatTargetName, chatTitle } from "./chatTitle";

test("chatTitle: まだない・空・空白だけの名前は Untitled Chat、前後の空白は除く（名前の部品 chatLabelParts と同じ決まり）", () => {
  for (const title of [null, undefined, "", "   ", "\n\t"]) assert.equal(chatTitle(title), UNTITLED_CHAT_TITLE, JSON.stringify(title));
  assert.equal(chatTitle("  調査  "), "調査");
  for (const title of ["", "   ", " 調査 "]) assert.equal(chatTitle(title), chatLabelParts({ title, task: null }, "ui").name, JSON.stringify(title));
});

test("chatTargetName: 空白だけの名前も代わりの名前で囲む・長い名前は省く・一覧にまだなければ「チャット」", () => {
  assert.equal(chatTargetName({ title: "  " }), `「${UNTITLED_CHAT_TITLE}」`);
  assert.equal(chatTargetName({ title: "とても長いチャットの名前です" }, 5), "「とても長…」");
  assert.equal(chatTargetName(undefined), "チャット");
});
