import assert from "node:assert/strict";
import { test } from "vitest";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { childTab, openTab, setPanelOpen } from "@/features/panel/ui";
import { chatSidePanel } from "@/features/chat/ui";
import { useChatPanelTestStore } from "./testing";
import { publishVisibleChildChats, receiveVisibleChildChats, receivedVisibleChildren } from "./childChatsRelay";
import { panelFollow } from "./panelFollow";
import { visibleChildIdsOf } from "./visibleChildChats";

installMemoryStorage();

type Sent = { children: Record<number, number[]> };

test("送る: 始めたらすぐ今の並びを送り、右の欄が変わるたびに送る（同じ並びは送らない）。やめたら送らない", () => {
  useChatPanelTestStore();
  openTab(chatSidePanel(5), childTab({ chatId: 5, childId: 51, projectId: 7, title: "子" }));
  setPanelOpen(chatSidePanel(5), true);
  const sent: Sent[] = [];
  const stop = publishVisibleChildChats((m) => sent.push(m));
  try {
    assert.deepEqual(sent, [{ children: { 5: [51] } }]);
    // パネルが変わっても、見えている子チャットの並びが同じなら送らない
    setPanelOpen(chatSidePanel(5), true);
    assert.equal(sent.length, 1);
    // 同じ欄の別の子チャットを表に出すと送る
    openTab(chatSidePanel(5), childTab({ chatId: 5, childId: 52, projectId: 7, title: "次の子" }));
    assert.deepEqual(sent.at(-1), { children: { 5: [52] } });
    // 右の欄を閉じると、その親の並びは消える
    setPanelOpen(chatSidePanel(5), false);
    assert.deepEqual(sent.at(-1), { children: {} });
    // 知らせに載せるので JSON にしても同じ
    assert.deepEqual(JSON.parse(JSON.stringify(sent)), sent);
  } finally {
    stop();
  }
  const count = sent.length;
  setPanelOpen(chatSidePanel(5), true);
  assert.equal(sent.length, count);
});

test("送る: 始め直すと、前と同じ並びでも送る（ウィンドウを開いた直後に今の値を届ける）", () => {
  useChatPanelTestStore();
  openTab(chatSidePanel(5), childTab({ chatId: 5, childId: 51, projectId: 7, title: "子" }));
  setPanelOpen(chatSidePanel(5), true);
  const sent: Sent[] = [];
  publishVisibleChildChats((m) => sent.push(m))();
  publishVisibleChildChats((m) => sent.push(m))();
  assert.deepEqual(sent, [{ children: { 5: [51] } }, { children: { 5: [51] } }]);
});

test("受ける: 受けている間は届いた並びを読み、やめたらこのウィンドウのパネルに戻る", () => {
  useChatPanelTestStore();
  openTab(chatSidePanel(5), childTab({ chatId: 5, childId: 51, projectId: 7, title: "このウィンドウの子" }));
  setPanelOpen(chatSidePanel(5), true);
  openTab(chatSidePanel(6), childTab({ chatId: 6, childId: 61, projectId: 7, title: "このウィンドウの子" }));
  setPanelOpen(chatSidePanel(6), true);
  let deliver: ((m: Sent) => void) | null = null;
  const stop = receiveVisibleChildChats((handler) => {
    deliver = handler;
    return () => {
      deliver = null;
    };
  });
  try {
    // 届くまでは、このウィンドウのパネルから読む
    assert.equal(receivedVisibleChildren(), null);
    assert.deepEqual(visibleChildIdsOf(5), [51]);
    assert.ok(deliver);
    (deliver as (m: Sent) => void)({ children: { 5: [55], 9: [91, 92] } });
    assert.deepEqual(visibleChildIdsOf(5), [55]);
    assert.deepEqual(visibleChildIdsOf(9), [91, 92]);
    // 届いた並びにない親は空（このウィンドウのパネルを混ぜない）
    assert.deepEqual(visibleChildIdsOf(6), []);
  } finally {
    stop();
  }
  assert.equal(deliver, null);
  assert.equal(receivedVisibleChildren(), null);
});

test("受ける: サイドバーの別ウィンドウの写し（panelFollow）を受けている間は、そちらを先に読む", () => {
  useChatPanelTestStore();
  const stopReceive = receiveVisibleChildChats((handler) => {
    handler({ children: { 5: [55] } });
    return () => {};
  });
  const endFollow = panelFollow.begin();
  try {
    panelFollow.apply({ drafts: [], spots: {}, children: { 5: [51] } });
    assert.deepEqual(visibleChildIdsOf(5), [51]);
  } finally {
    endFollow();
    stopReceive();
  }
});
