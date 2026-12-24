import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { openTargets, type OpenTargetHandler } from "@/foundation/ui/navigation/open";
import { swapContributions } from "@/foundation/ui/points";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { chatsApi, chatSidePanel } from "@/features/chat/ui";
import { composerSlots, createNewChatDraft, loadComposerSlots, type NewChatDraft } from "@/features/composer/ui";
import { chatTab, childTab, draftScope, newChatTab, openTab, panelStateOf, showTab } from "@/features/panel/ui";
import { CHAT_SURFACES } from "@/features/chatPanel/ui/chatSurfaces";
import { useChatPanelTestStore } from "@/features/chatPanel/ui/testing";
import { draftBecameChat } from "./draftSent";

installMemoryStorage();

const PANEL = "kanban:7";
const chat = (id: number) => makeChat(id, { project_id: 7 });
const keys = (panel: string) => panelStateOf(panel).tabs.map((t) => t.key);

/** チャット 1・下書き new:a（draft の中身）・チャット 2 のタブを並べたチャットのパネル（extra はほかに登録するもの）。返り値は、店・URL にしたチャット・固定したチャット */
function panelWithDraft(draft: Partial<NewChatDraft> = {}, extra: Parameters<typeof useTestContributions>[0] = []) {
  const store = useChatPanelTestStore(CHAT_SURFACES);
  const [shown, pinned]: number[][] = [[], []];
  const handler: OpenTargetHandler<"chat"> = { kind: "chat", open: ({ chatId }) => shown.push(chatId) > 0 };
  useTestContributions([openTargets.item(handler), ...extra]);
  vi.spyOn(chatsApi, "pinChat").mockImplementation(async (id) => (pinned.push(id), chat(id)));
  createNewChatDraft("new:a", { projectId: 7 }, undefined, { text: "書きかけ", ...draft });
  for (const tab of [chatTab(chat(1)), newChatTab("new:a"), chatTab(chat(2))]) openTab(PANEL, tab);
  return { store, shown, pinned };
}

test("送った下書きのタブを同じ位置でできたチャットに替え、固定・右の欄の中身を引き継ぐ。下書きのタブがこのウィンドウになければ何もしない", () => {
  const { pinned } = panelWithDraft({ pinned: true });
  const child = childTab({ chatId: 1, childId: 3, projectId: 7, title: "開いていたもの" });
  openTab(chatSidePanel(draftScope("new:a")), child);
  assert.equal(draftBecameChat("new:other", chat(8)), false);
  assert.deepEqual([keys(PANEL), pinned], [["chat:1", "new:a", "chat:2"], []]);
  assert.equal(draftBecameChat("new:a", chat(9)), true);
  assert.deepEqual([keys(PANEL), pinned], [["chat:1", "chat:9", "chat:2"], [9]]);
  assert.deepEqual([keys(chatSidePanel(9)), keys(chatSidePanel(draftScope("new:a")))], [[child.key], []]);
  // もう一度知らされても（送ったウィンドウが受けた答えと、コアの知らせの両方）、2 回は替えない
  assert.equal(draftBecameChat("new:a", chat(9)), false);
  assert.deepEqual(pinned, [9]);
});

test.each([
  { name: "見ているまま", front: "new:a", onScreen: true, shown: [9] },
  { name: "ほかのタブへ移っていた", front: "chat:2", onScreen: true, shown: [] },
  { name: "ほかの画面へ移っていた", front: "new:a", onScreen: false, shown: [] },
])("チャットのパネル: できるまで見ていたときだけ、できたチャットを URL にする（$name）", ({ front, onScreen, shown: expected }) => {
  const { store, shown } = panelWithDraft();
  if (onScreen) onTestFinished(store.mount(PANEL));
  showTab(PANEL, front);
  draftBecameChat("new:a", chat(9));
  assert.deepEqual(shown, expected);
  assert.deepEqual(keys(PANEL), ["chat:1", "chat:9", "chat:2"]);
});

test("音声モードを引き継ぐチャットは、タブを替える前に決める（替えると下書きのチャット欄が閉じて、音声モードも終わる）", async () => {
  // 読み終えた差し込みを、ほかのテストに残さない（登録のない形で読み直す）
  onTestFinished(() => {
    const restore = swapContributions([]);
    return loadComposerSlots().finally(restore);
  });
  const notDrawn = () => assert.fail("描かない");
  const claimed: [number, string[]][] = [];
  const claimHandoff = (id: number) => void claimed.push([id, keys(PANEL)]);
  panelWithDraft({}, [composerSlots.item({ kind: "voice", id: "voice", load: async () => ({ useField: notDrawn, useMode: notDrawn, claimHandoff }) })]);
  await loadComposerSlots();
  draftBecameChat("new:a", chat(9));
  assert.deepEqual(claimed, [[9, ["chat:1", "new:a", "chat:2"]]]);
});
