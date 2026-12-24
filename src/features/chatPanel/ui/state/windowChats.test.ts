import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { popoutKinds } from "@/foundation/ui/navigation/popout";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { fakeWindows, reopenPopout } from "@/foundation/ui/testing/fakeWindows";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { chatTab, openTab, panelStateOf } from "@/features/panel/ui";
import { useChatPanelTestStore } from "@/features/chatPanel/ui/testing";
import { announceWindowChats, holdChatsElsewhere } from "./windowChats";

installMemoryStorage();

test("別ウィンドウにあるチャット: メインのウィンドウのチャットのパネルにタブがあれば閉じる（ないチャットの欄はそのまま）", () => {
  useChatPanelTestStore();
  openTab("kanban:1", chatTab(makeChat(1, { project_id: 1 })));
  openTab("kanban:1", chatTab(makeChat(2, { project_id: 1 })));
  holdChatsElsewhere([{ panel: "kanban:1", chatId: 1 }]);
  assert.deepEqual(
    panelStateOf("kanban:1").tabs.map((t) => t.key),
    ["chat:2"],
  );
});

test("チャットの別ウィンドウ: 開いたとき・メインのウィンドウが起動し直したときは全部のチャットを、また開かれたときは渡されたチャットだけを知らせる", () => {
  useChatPanelTestStore();
  useTestContributions([
    popoutKinds.item({ kind: "chats", fields: { panel: "string", key: "string", projectId: "number", chatId: "number?", again: "number?" }, label: "", Page: () => null }),
  ]);
  const route = { kind: "chats", panel: "kanban:1", key: "chat:1", chatId: 1, projectId: 1 } as const;
  for (const id of [1, 2]) openTab("cwin:win-1-chat:1", chatTab(makeChat(id, { project_id: 1 })));
  const windows = fakeWindows();
  const main = windows.join();
  const told: string[] = [];
  main.on("chatWindowTabs", (m) => told.push(m.chats.map((c) => `${c.panel} の ${c.chatId}`).join("・")));
  onTestFinished(announceWindowChats(route, windows.join()));
  main.post("mainWindowReady", null);
  assert.deepEqual(told.splice(0), ["kanban:1 の 1・kanban:1 の 2", "kanban:1 の 1・kanban:1 の 2"]);
  void reopenPopout(main, route);
  assert.deepEqual(told, ["kanban:1 の 1"]);
});
