import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { closedLinks, linkedChatsExt, NO_LINKS, openedLinks, syncLinkedTabs, type LinkState } from "./linkedTabs";
import type { PanelTab } from "@/features/panel/ui";

const chatTab = (id: number): PanelTab => ({ key: `chat:${id}`, kind: "chat", id, projectId: 1, title: `チャット${id}` });
const browser: PanelTab = { key: "browser:1", kind: "browser", url: "", title: "" };
const ids = (tabs: readonly PanelTab[]) => tabs.map((t) => t.key);
const links = (linked: number[], dismissed: number[] = [], extra: number[] = []): LinkState => ({ linked, dismissed, extra });

test("サイドバーとの連動: 一覧にあってタブのないチャットを一覧の並びで足し、一覧から外れたチャットのタブは閉じる", () => {
  const { tabs, links: next } = syncLinkedTabs([chatTab(1), browser, chatTab(9)], [makeChat(3), makeChat(1), makeChat(2)], NO_LINKS);
  assert.deepEqual(ids(tabs), ["chat:1", "browser:1", "chat:3", "chat:2"]);
  // 一覧の ID を覚える（開く・閉じるときに、サイドバーに出ているかを見る）
  assert.deepEqual([...next.linked].sort(), [1, 2, 3]);
});

test("サイドバーとの連動: 変わらなければ同じ配列と同じ覚えを返す（一覧の並びが変わっただけでも）", () => {
  const before = [chatTab(1), chatTab(2)];
  const known = links([1, 2], [2]);
  const next = syncLinkedTabs(before, [makeChat(2), makeChat(1)], known);
  assert.equal(next.tabs, before);
  assert.equal(next.links, known);
});

test("サイドバーとの連動: 表示だけ消したチャットは足さず、一覧から外れたら忘れる", () => {
  const first = syncLinkedTabs([chatTab(1)], [makeChat(1), makeChat(2)], links([], [2]));
  assert.deepEqual(ids(first.tabs), ["chat:1"]);
  const gone = syncLinkedTabs(first.tabs, [makeChat(1)], first.links);
  assert.deepEqual(gone.links.dismissed, []);
});

test("サイドバーとの連動: 一覧にないのに自分で開いたチャット（extra）は残し、一覧に入ったら extra から外す", () => {
  const kept = syncLinkedTabs([chatTab(1), chatTab(5)], [makeChat(1)], links([], [], [5]));
  assert.deepEqual(ids(kept.tabs), ["chat:1", "chat:5"]);
  const joined = syncLinkedTabs(kept.tabs, [makeChat(1), makeChat(5)], kept.links);
  assert.deepEqual(joined.links.extra, []);
  // extra でなくなったので、次に一覧から外れたら閉じる
  assert.deepEqual(ids(syncLinkedTabs(joined.tabs, [makeChat(1)], joined.links).tabs), ["chat:1"]);
});

test("サイドバーとの連動: 開いたチャットは表示だけ消した覚えを消し、一覧になければ extra に残す", () => {
  assert.deepEqual(openedLinks(links([1, 2], [2]), 2), links([1, 2], []));
  assert.deepEqual(openedLinks(links([1]), 7), links([1], [], [7]));
  // 変わらなければ同じ覚え
  const known = links([1]);
  assert.equal(openedLinks(known, 1), known);
});

test("サイドバーとの連動: 利用者が閉じたサイドバーのチャットだけ覚え、アーカイブ・削除のあと（dismiss: false）は覚えない", () => {
  assert.deepEqual(closedLinks(links([1, 2], [], [7]), [1, 7], true), links([1, 2], [1], []));
  assert.deepEqual(closedLinks(links([1, 2]), [1], false), links([1, 2]));
});

test("チャットのパネルの欄の連動: 一覧にないのに開いたチャットは閉じるまで残し、表示だけ消していたチャットはまた出す", () => {
  const synced = linkedChatsExt.sync!([], NO_LINKS, [makeChat(1)]);
  const dismissed = linkedChatsExt.onClose!(synced.ext, [chatTab(1)], true);
  assert.deepEqual(dismissed.dismissed, [1]);
  const reopened = linkedChatsExt.onOpen!(linkedChatsExt.onOpen!(dismissed, chatTab(1)), chatTab(5));
  assert.deepEqual(reopened.dismissed, []);
  assert.deepEqual(reopened.extra, [5]);
  assert.ok(linkedChatsExt.linked!(reopened, chatTab(1)) && !linkedChatsExt.linked!(reopened, chatTab(5)) && !linkedChatsExt.linked!(reopened, browser));
});

test("チャットのパネルの欄の連動: 利用者が閉じたチャットは覚えて出し直さず、アーカイブ・削除のあと（dismiss: false）は覚えない", () => {
  const s = linkedChatsExt.sync!([], NO_LINKS, [makeChat(1), makeChat(2)]);
  assert.deepEqual(ids(s.tabs), ["chat:1", "chat:2"]);
  assert.deepEqual(linkedChatsExt.onClose!(s.ext, [chatTab(1)], false).dismissed, []);
  const closed = linkedChatsExt.onClose!(s.ext, [chatTab(1)], true);
  const again = linkedChatsExt.sync!([chatTab(2)], closed, [makeChat(1), makeChat(2)]);
  assert.deepEqual(ids(again.tabs), ["chat:2"]);
});

test("別ウィンドウで送ったばかりのチャット: 知らされてから一覧に入るまでに、ほかの変更でそろえ直しても忘れず、一覧に入ってもタブを足さない（一覧から外れたら忘れる）", () => {
  const before = linkedChatsExt.sync!([], NO_LINKS, [makeChat(1)]);
  const held = linkedChatsExt.sync!(before.tabs, before.ext, { held: [3] });
  const changed = linkedChatsExt.sync!(held.tabs, held.ext, [makeChat(1), makeChat(2)]);
  const joined = linkedChatsExt.sync!(changed.tabs, changed.ext, [makeChat(1), makeChat(2), makeChat(3)]);
  assert.deepEqual(ids(joined.tabs), ["chat:1", "chat:2"]);
  const gone = linkedChatsExt.sync!(joined.tabs, joined.ext, [makeChat(1), makeChat(2)]);
  assert.deepEqual(gone.ext.dismissed, []);
});

test("別ウィンドウにあるチャット: 知らされたら表示だけ消したことにし、あとで一覧が届いても足さない（メインのウィンドウを読み込み直したとき）", () => {
  const held = linkedChatsExt.sync!([], NO_LINKS, { held: [2] });
  assert.deepEqual(held.ext.dismissed, [2]);
  const loaded = linkedChatsExt.sync!(held.tabs, held.ext, [makeChat(1), makeChat(2)]);
  assert.deepEqual(ids(loaded.tabs), ["chat:1"]);
  assert.deepEqual(loaded.ext.dismissed, [2]);
});
