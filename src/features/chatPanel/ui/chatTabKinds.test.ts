import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import { answerChoices } from "@/foundation/ui/testing/askHost";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { loadKnownChats } from "@/features/chat/ui/testing";
import { createNewChatDraft, discardNewChatDraft } from "@/features/composer/ui";
import { chatTab, childTab, newChatTab } from "@/features/panel/ui";
import { chatTabKind, childTabKind, newChatTabKind } from "./chatTabKinds";

installMemoryStorage();

const chat = chatTab({ id: 1, project_id: 1, title: "開いたときの名前" });
const child = childTab({ chatId: 1, childId: 2, projectId: 1, title: "開いたときの子の名前" });

test("チャット・子チャットのタブの名前の欄と × の確かめ: タブを開いたあとに変わっていれば、いまの名前を出す（タスクの番号と状態は添えない）", async () => {
  await loadKnownChats([makeChat(1, { title: "いまの名前", task: makeChatTask(63) }), makeChat(2, { title: "いまの子の名前", parent_chat_id: 1 })]);
  assert.equal(chatTabKind.rename?.initial(chat), "いまの名前");
  assert.equal(childTabKind.rename?.initial(child), "いまの子の名前");
  const asked = answerChoices(null, null);
  const at = { panel: "kanban:1", close: () => assert.fail("やめたら閉じない") };
  chatTabKind.close?.(chat, at);
  childTabKind.close?.(child, at);
  await vi.waitFor(() => assert.deepEqual(asked.map((a) => a.title).sort(), ["チャット「いまの名前」を閉じます", "チャット「いまの子の名前」を閉じます"]));
});

test("まだ届いていないチャット・子チャットは、タブに覚えた名前を出す", () => {
  assert.equal(chatTabKind.rename?.initial(chat), "開いたときの名前");
  assert.equal(childTabKind.rename?.initial(child), "開いたときの子の名前");
  assert.equal(chatTabKind.rename?.initial(chatTab({ id: 3, project_id: 1 })), "");
});

test("新しいチャットのタブの名前: 空にして決められ、決めると付けた名前を外して書き始めの行に戻す。チャット・子チャットの名前は空にできない", () => {
  const tab = newChatTab("new-1");
  createNewChatDraft(tab.key, { projectId: 1 }, undefined, { text: "ログイン画面を作って", title: "ログイン" });
  assert.deepEqual([newChatTabKind.label(tab), newChatTabKind.rename?.initial(tab)], ["ログイン", "ログイン"]);
  assert.equal(newChatTabKind.rename?.allowEmpty, true);
  newChatTabKind.rename?.submit(tab, "", "kanban:1");
  assert.equal(newChatTabKind.label(tab), "ログイン画面を作って");
  assert.deepEqual([chatTabKind.rename?.allowEmpty, childTabKind.rename?.allowEmpty], [undefined, undefined]);
  discardNewChatDraft(tab.key);
});
