import assert from "node:assert/strict";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";
import { EMPTY_CHAT_LIVE } from "@shared/chat/chatLive";
import { AI_SHOW_VISUAL_TOOL } from "@shared/chat/indexedTools";
import { makeChat, makeEvent } from "@shared/chat/testing";
import type { TimelineItem } from "@/features/conversation/ui/timelineItems";
import { lastResultIdOf, workingLabel, type ChatActivity } from "./workingLabel";

const renderLabel = (item: TimelineItem | undefined, live = EMPTY_CHAT_LIVE, streaming = false): string => {
  const activity: ChatActivity = { parent: { level: "active", minutes: 0 }, stalled: [] };
  return renderToStaticMarkup(createElement(Fragment, null, workingLabel(makeChat(1, { status: "running" }), item, streaming, live, 0, activity)));
};

test("workingLabel: 図を描いている間・未結果の図ツール呼び出し・call なしの図項目を安全に表示できる", () => {
  const pendingCall = { use: makeEvent(1, "tool_use", { id: "v1", name: AI_SHOW_VISUAL_TOOL, input: {} }) };
  const pendingVisual: TimelineItem = { kind: "visual", key: "v1", call: pendingCall };

  // 1. live.drawing_visual 中は専用の文言を出す
  assert.match(renderLabel(undefined, { ...EMPTY_CHAT_LIVE, drawing_visual: true }), /図を描いています/);

  // 2. result 未着の図ツール呼び出し中はツール実行中の文言を出す
  assert.match(renderLabel(pendingVisual), /ツールを実行中/);

  // 3. call がない位置不明 visual 項目でも visual が undefined / defined いずれも非 null 例外なく描画できる
  const orphanWithVisual: TimelineItem = {
    kind: "visual",
    key: "visual-2",
    visual: makeEvent(2, "visual", { action: "show", visual_id: "v-11111111", kind: "svg", code: "<svg/>", lead: "x" }),
  };
  const emptyVisual: TimelineItem = { kind: "visual", key: "empty" };
  assert.match(renderLabel(orphanWithVisual), /考えています/);
  assert.match(renderLabel(emptyVisual), /考えています/);
});

test("lastResultIdOf: 末尾の result イベント ID を返し、なければ 0", () => {
  assert.equal(lastResultIdOf([]), 0);
  assert.equal(lastResultIdOf([makeEvent(3, "result", { status: "completed" }), makeEvent(4, "text", { text: "後" })]), 3);
});
