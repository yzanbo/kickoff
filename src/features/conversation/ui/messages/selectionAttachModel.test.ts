import assert from "node:assert/strict";
import { test } from "vitest";
import { selectionAttachButtons } from "./selectionAttachModel";

test("selectionAttachButtons: ツールパネルのノートのチャットは「いま見ているチャットに追加・ノートのチャットに追加・新しいチャットで聞く」の順で、子チャットを出さない", () => {
  const buttons = selectionAttachButtons({
    chatId: 10,
    role: "note",
    inToolPanel: true,
    viewingChatId: 5,
    viewingChatName: "「機能開発」",
    canAskNewChat: true,
  });
  assert.deepEqual(
    buttons.map((b) => b.label),
    ["いま見ているチャットに追加", "ノートのチャットに追加", "新しいチャットで聞く"],
  );
  assert.equal(buttons[0].kind, "append");
  if (buttons[0].kind === "append") {
    assert.equal(buttons[0].chatId, 5);
    assert.match(buttons[0].title, /「機能開発」の入力欄に足します/);
  }
  assert.equal(buttons[1].kind, "append");
  if (buttons[1].kind === "append") assert.equal(buttons[1].chatId, 10);
  assert.equal(buttons.some((b) => b.kind === "askChild"), false);
});

test("selectionAttachButtons: ツールパネルのノートのチャットで、いま見ているチャットがない・同じチャットのときは「いま見ているチャットに追加」を出さない", () => {
  const noViewing = selectionAttachButtons({ chatId: 10, role: "note", inToolPanel: true, viewingChatId: null, viewingChatName: "", canAskNewChat: true });
  assert.deepEqual(noViewing.map((b) => b.label), ["ノートのチャットに追加", "新しいチャットで聞く"]);
  const sameChat = selectionAttachButtons({ chatId: 10, role: "note", inToolPanel: true, viewingChatId: 10, viewingChatName: "「メモ」", canAskNewChat: true });
  assert.deepEqual(sameChat.map((b) => b.label), ["ノートのチャットに追加", "新しいチャットで聞く"]);
});

test("selectionAttachButtons: ツールパネルの外では「チャットに追加」「新しい子チャットで聞く」を出し、新しいチャットを開ける所だけ 3 つ目を出す", () => {
  assert.deepEqual(
    selectionAttachButtons({ chatId: 1, role: "chat", inToolPanel: false, viewingChatId: null, viewingChatName: "", canAskNewChat: true }).map((b) => b.label),
    ["チャットに追加", "新しい子チャットで聞く", "新しいチャットで聞く"],
  );
  assert.deepEqual(
    selectionAttachButtons({ chatId: 1, role: "note", inToolPanel: false, viewingChatId: null, viewingChatName: "", canAskNewChat: false }).map((b) => b.label),
    ["チャットに追加", "新しい子チャットで聞く"],
  );
});
