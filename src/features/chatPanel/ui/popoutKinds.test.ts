import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { openTargets, type OpenTargetHandler } from "@/foundation/ui/navigation/open";
import { configureRouter } from "@/foundation/ui/navigation/router";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { createNewChatDraft } from "@/features/composer/ui";
import { focusedTabOf, panelStateOf } from "@/features/panel/ui";
import { CHAT_SURFACES } from "./chatSurfaces";
import { chatsPopout } from "./popoutKinds";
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
