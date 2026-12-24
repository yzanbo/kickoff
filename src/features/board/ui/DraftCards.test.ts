import assert from "node:assert/strict";
import { createElement, type ComponentProps, type ReactNode } from "react";
import { test } from "vitest";
import { RouteContext, type Route } from "@/foundation/ui/navigation/router";
import { keyPress, renderSteps } from "@/foundation/ui/testing/renderSteps";
import type { PlacedDraft } from "@/features/chatPanel/ui";
import { DraftCard } from "./DraftCards";

const BOARD: Route = { name: "project", id: 1, tab: "board" };

/** プロジェクト 1 のチャットのパネルで表示中の下書き */
const makeDraft = (patch: Partial<PlacedDraft> = {}): PlacedDraft => ({ key: "new-1", projectId: 1, text: "", panel: "kanban:1", showing: true, pinned: false, ...patch });

/** route の画面で描いたカードの HTML（press を渡せば、押したあと） */
const cardHtml = (draft: PlacedDraft, route: Route, press?: (card: ComponentProps<"button">) => void) =>
  renderSteps(
    () => DraftCard({ draft }),
    press ? [(find) => press(find("button"))] : [],
    (card: ReactNode) => createElement(RouteContext.Provider, { value: route }, card),
  );

test("下書きのカード: チャットのパネルで表示中のままの下書きも、ボードにいる間は選択中に見せない", () => {
  assert.match(cardHtml(makeDraft(), { name: "project", id: 1, tab: "chats" }), /class="draft-card selected"/);
  assert.match(cardHtml(makeDraft(), BOARD), /class="draft-card"/);
  assert.match(cardHtml(makeDraft(), { name: "allView", id: "board" }), /class="draft-card"/);
});

test("下書きのカード: 名前はサイドバー・タブと同じ（書き始めの行）で、下にはその続きだけを出し、同じ文を 2 回並べない", () => {
  const textOf = (html: string) => [...html.matchAll(/>([^<>]+)</g)].map((m) => m[1]);
  assert.deepEqual(textOf(cardHtml(makeDraft(), BOARD)), ["New Chat"]);
  assert.deepEqual(textOf(cardHtml(makeDraft({ text: "ログイン画面を作って" }), BOARD)), ["ログイン画面を作って"]);
  assert.deepEqual(textOf(cardHtml(makeDraft({ text: "ログイン画面を作って\n色は青" }), BOARD)), ["ログイン画面を作って", "色は青"]);
  assert.deepEqual(textOf(cardHtml(makeDraft({ title: "ログイン", text: "ログイン画面を作って" }), BOARD)), ["ログイン", "ログイン画面を作って"]);
});

test("下書きのカード: 名前を変えている間は、名前に出していた行も下に出す", () => {
  const html = cardHtml(makeDraft({ text: "ログイン画面を作って\n色は青" }), BOARD, (card) => card.onKeyDown?.(keyPress("Enter")));
  assert.match(html, /<span class="draft-card-text">ログイン画面を作って\n色は青<\/span>/);
});

test("下書きのカード: Enter で、チャットのカードと同じく名前を変え始める。ダブルクリックは、ただ 2 回押したのと同じ", () => {
  assert.doesNotMatch(cardHtml(makeDraft(), BOARD), /<input/);
  assert.match(cardHtml(makeDraft(), BOARD, (card) => card.onKeyDown?.(keyPress("Enter"))), /<input/);
  cardHtml(makeDraft(), BOARD, (card) => assert.equal(card.onDoubleClick, undefined));
});
