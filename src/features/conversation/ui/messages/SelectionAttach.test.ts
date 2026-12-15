import assert from "node:assert/strict";
import { test } from "vitest";
import { pickSideSelection, type Picked } from "./SelectionAttach";

const SAMPLE_CODE: Picked = { rect: { left: 10, top: 20, width: 80 }, quote: "`a.ts` の 1 行目" };
const SAMPLE_TEXT: Picked = { rect: { left: 10, top: 30, width: 60 }, quote: "> 本文" };

test("pickSideSelection: excludeNoteChat が真でノートのチャット内のときは pickedInCode より前に除外する", () => {
  const calls: string[] = [];
  const picked = pickSideSelection({
    root: null,
    mainChatId: 10,
    excludeNoteChat: true,
    selectedChat: { chatId: 12, role: "note" },
    pickCode: () => {
      calls.push("code");
      return SAMPLE_CODE;
    },
    pickQuotable: () => {
      calls.push("quotable");
      return SAMPLE_TEXT;
    },
  });
  assert.equal(picked, undefined);
  assert.deepEqual(calls, []);
});

test("pickSideSelection: excludeNoteChat が偽のノートのチャット・または子チャット/チャット外では通常どおり拾う", () => {
  // 右の欄のノートのチャット（excludeNoteChat: false）: コード選択が優先、本文選択は noteChatId なし
  assert.equal(
    pickSideSelection({
      root: null,
      mainChatId: 10,
      excludeNoteChat: false,
      selectedChat: { chatId: 12, role: "note" },
      pickCode: () => SAMPLE_CODE,
      pickQuotable: () => SAMPLE_TEXT,
    }),
    SAMPLE_CODE,
  );
  assert.deepEqual(
    pickSideSelection({
      root: null,
      mainChatId: 10,
      excludeNoteChat: false,
      selectedChat: { chatId: 12, role: "note" },
      pickCode: () => undefined,
      pickQuotable: () => SAMPLE_TEXT,
    }),
    SAMPLE_TEXT,
  );

  // excludeNoteChat: true でも子チャットやチャット外なら拾う（子チャットなら noteChatId に子チャット ID）
  assert.deepEqual(
    pickSideSelection({
      root: null,
      mainChatId: 10,
      excludeNoteChat: true,
      selectedChat: { chatId: 15, role: "child" },
      pickCode: () => undefined,
      pickQuotable: () => SAMPLE_TEXT,
    }),
    { ...SAMPLE_TEXT, noteChatId: 15 },
  );
  assert.equal(
    pickSideSelection({
      root: null,
      mainChatId: 10,
      excludeNoteChat: true,
      selectedChat: undefined,
      pickCode: () => SAMPLE_CODE,
      pickQuotable: () => SAMPLE_TEXT,
    }),
    SAMPLE_CODE,
  );
});
