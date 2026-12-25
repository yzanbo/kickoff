import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { loadActiveChats } from "@/features/chat/ui/testing";
import type { PanelTab } from "@/features/panel/ui";
import { contributes } from "./contributes";
import { userViewTabs, type UserViewTabDescriber } from "./points";

const describers = contributes.flatMap((c) => (c.point === userViewTabs ? [c.value as UserViewTabDescriber] : []));
const titleOf = (tab: PanelTab) => {
  const view = describers.find((d) => d.kind === tab.kind)!.describe(tab);
  return "title" in view ? view.title : undefined;
};

test("見ているもの: チャット・子チャットの名前は、タブが覚えた名前より、いまの名前を先に使う", async () => {
  await loadActiveChats([makeChat(9401, { title: "いまの名前" }), makeChat(9402, { title: "子のいまの名前", parent_chat_id: 9401 })]);
  assert.equal(titleOf({ kind: "chat", key: "c", id: 9401, projectId: 1, title: "前の名前" }), "いまの名前");
  assert.equal(titleOf({ kind: "child", key: "d", chatId: 9401, childId: 9402, projectId: 1, title: "開いたときの名前" }), "子のいまの名前");
  // まだ届いていないチャットは、タブが覚えた名前
  assert.equal(titleOf({ kind: "chat", key: "e", id: 9499, projectId: 1, title: "覚えた名前" }), "覚えた名前");
  assert.equal(titleOf({ kind: "child", key: "f", chatId: 9401, childId: 9498, projectId: 1, title: "覚えた名前" }), "覚えた名前");
});
