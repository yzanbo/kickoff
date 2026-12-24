import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { test } from "vitest";
import { RouteContext, type Route } from "@/foundation/ui/navigation/router";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { DraftCard } from "./DraftCards";

/** プロジェクト 1 のチャットのパネルで表示中の下書き */
const makeDraft = (patch: Partial<PlacedDraft> = {}): PlacedDraft => ({ key: "new-1", projectId: 1, text: "", panel: "kanban:1", showing: true, pinned: false, ...patch });

/** route の画面で描いたカードの HTML */
const cardHtml = (draft: PlacedDraft, route: Route) => renderToString(createElement(RouteContext.Provider, { value: route }, createElement(DraftCard, { draft })));

test("下書きのカード: チャットのパネルで表示中のままの下書きも、ボードにいる間は選択中に見せない", () => {
  assert.match(cardHtml(makeDraft(), { name: "project", id: 1, tab: "chats" }), /class="draft-card selected"/);
  assert.match(cardHtml(makeDraft(), { name: "project", id: 1, tab: "board" }), /class="draft-card"/);
  assert.match(cardHtml(makeDraft(), { name: "allView", id: "board" }), /class="draft-card"/);
});
