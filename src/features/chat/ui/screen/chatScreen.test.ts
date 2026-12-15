import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { knownChatsForStore } from "@/features/chat/ui/store/knownChats";
import { askInNewChatOf, type ChatScreenValue } from "./chatScreen";

function screenWith(chatId: number, openNewChat: ChatScreenValue["host"]["openNewChat"]): ChatScreenValue {
  return {
    chatId,
    projectId: 10,
    role: "note",
    host: { surface: "note", pausable: false, side: null, mainChatId: null, openNewChat },
    root: { current: null },
  };
}

test("askInNewChatOf: host.openNewChat の戻り値（Promise<boolean> / boolean / void）を Promise<boolean> にして返す", async () => {
  knownChatsForStore.remember(makeChat(41, { project_id: 10, group_id: 3 }));
  onTestFinished(() => knownChatsForStore.forget(41));

  const cancelled = askInNewChatOf(screenWith(41, async () => false));
  assert.ok(cancelled);
  assert.equal(await cancelled({ text: "x", attachments: [] }), false);

  const opened = askInNewChatOf(screenWith(41, async () => true));
  assert.ok(opened);
  assert.equal(await opened({ text: "x", attachments: [] }), true);

  const voidOpener = askInNewChatOf(screenWith(41, () => {}));
  assert.ok(voidOpener);
  assert.equal(await voidOpener({ text: "x", attachments: [] }), true);

  // 未登録のチャット ID なら開かず false
  const missing = askInNewChatOf(screenWith(999, async () => true));
  assert.ok(missing);
  assert.equal(await missing({ text: "x", attachments: [] }), false);

  assert.equal(askInNewChatOf(screenWith(41, undefined)), undefined);
});
