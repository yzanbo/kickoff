import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { openTargets, type OpenTargetHandler } from "@/foundation/ui/navigation/open";
import { configureRouter } from "@/foundation/ui/navigation/router";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { makeChat } from "@shared/chat/testing";
import { loadActiveChats } from "@/features/chat/ui/testing";
import { chatsApi } from "@/features/chat/ui";
import { createNewChatDraft } from "@/features/composer/ui";
import { focusedTabOf, panelStateOf } from "@/features/panel/ui";
import { CHAT_SURFACES } from "./chatSurfaces";
import { chatPopout, chatsPopout } from "./popoutKinds";
import { useChatPanelTestStore } from "./testing";

installMemoryStorage();
configureRouter({ projectViews: ["board"], defaultView: "board", allViews: ["projects"], defaultAllView: "projects" });

test("チャットの別ウィンドウを戻す: 続けて戻したタブは、画面を描く前に次の画面へ替わっても、どれもチャットのパネルに開き、最後のものを表に出す", () => {
  vi.stubGlobal("location", { hash: "#/projects/2" });
  useChatPanelTestStore(CHAT_SURFACES);
  const shown: number[] = [];
  const handler: OpenTargetHandler<"chat"> = { kind: "chat", open: ({ chatId }) => shown.push(chatId) > 0 };
  useTestContributions([openTargets.item(handler)]);
  createNewChatDraft("new:a", { projectId: 7 }, undefined, { text: "書きかけ" });
  const route = { kind: "chats", panel: "kanban:7", projectId: 7 } as const;
  for (const tab of [{ key: "chat:2", chatId: 2 }, { key: "new:a" }, { key: "chat:1", chatId: 1 }]) void chatsPopout.dock?.({ ...route, ...tab });
  const panel = panelStateOf("kanban:7");
  assert.deepEqual(panel.tabs.map((t) => t.key), ["chat:2", "new:a", "chat:1"]);
  assert.equal(focusedTabOf(panel)?.key, "chat:1");
  assert.deepEqual(shown, [2, 1]);
});

test("子チャットの別ウィンドウを戻す: チャットの一覧をまだ読めていなければ（読み込みに失敗しても）、届くのを待ってから、親の右の欄に開く", async () => {
  vi.stubGlobal("location", { hash: "#/projects/7" });
  useChatPanelTestStore(CHAT_SURFACES);
  useTestContributions([openTargets.item({ kind: "chat", open: () => true } satisfies OpenTargetHandler<"chat">)]);
  const failing = vi.spyOn(chatsApi, "allChats").mockRejectedValue(new Error("読めない"));
  const docked = chatPopout.dock?.({ kind: "chat", chatId: 2 });
  await vi.waitFor(() => assert.equal(failing.mock.settledResults.length, 1));
  assert.deepEqual(panelStateOf("agents:1").tabs, []);
  await loadActiveChats([makeChat(1, { project_id: 7 }), makeChat(2, { project_id: 7, parent_chat_id: 1 })]);
  await docked;
  assert.deepEqual(panelStateOf("agents:1").tabs.map((t) => t.kind), ["child"]);
});
