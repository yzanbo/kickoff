import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { MAIN_WINDOW_ID } from "@/foundation/ui/navigation/windowId";
import { fakeWindows } from "@/foundation/ui/testing/fakeWindows";
import { panelTabs, type TransferredTab } from "@/features/panel/ui/kind";
import { openTab } from "@/features/panel/ui/state/actions";
import { allPanels, panelStateOf } from "@/features/panel/ui/state/panelStore";
import { defineSurface } from "@/features/panel/ui/surface";
import { testTabKind, useTestPanelStore } from "@/features/panel/ui/testing";
import { closeMovedOutTabs, movingMimeFor, movingMimeOf, parseMovingTab, takeMovingTab, writeMovingTab } from "./tabTransfer";

// 移せる種類（本物はブラウザ = browser、チャット・新しいチャット = chatPanel が transfer を持つ。ここでは受け渡しの仕組みだけを確かめる）
const kinds = [
  testTabKind("browser", {
    transfer: {
      save: (t) => ({ kind: "browser", key: t.key, url: t.url, title: t.title }),
      load: (v: TransferredTab) => (typeof v.url === "string" && typeof v.title === "string" ? { kind: "browser", key: v.key, url: v.url, title: v.title } : null),
      shownAs: "browser",
    },
  }),
  testTabKind("chat", {
    transfer: {
      save: (t) => ({ kind: "chat", key: t.key, id: t.id, projectId: t.projectId }),
      load: (v: TransferredTab) => (typeof v.id === "number" && typeof v.projectId === "number" ? { kind: "chat", key: v.key, id: v.id, projectId: v.projectId } : null),
      shownAs: "chat",
      dismiss: true,
    },
  }),
  testTabKind("new", { transfer: { save: (t) => ({ kind: "new", key: t.key }), load: (v: TransferredTab) => ({ kind: "new", key: v.key }), shownAs: "chat" } }),
];
/** ほかのウィンドウの ID */
const OTHER = "/popout/chats?key=chat:7";
const keysOf = (panel: string) => panelStateOf(panel).tabs.map((t) => t.key);
const install = () => {
  useTestContributions(kinds.map((k) => panelTabs.item(k)));
  useTestPanelStore({ kinds });
};

test("ウィンドウをまたいで渡すタブ: どのウィンドウのどの欄のものかを付けて渡し、種類の transfer で読む。知らない種類・形が合わなければ null", () => {
  install();
  const data = new Map<string, string>();
  const browser = { kind: "browser", key: "browser:1:abc", url: "https://example.com/", title: "Example" } as const;
  writeMovingTab({ setData: (mime, text) => void data.set(mime, text) } as Pick<DataTransfer, "setData"> as DataTransfer, "side:21", browser);
  assert.deepEqual(parseMovingTab(data.get(movingMimeOf("browser"))!), { window: MAIN_WINDOW_ID, panel: "side:21", tab: browser });
  const chat = { window: OTHER, panel: "kanban:21", tab: { kind: "chat", key: "chat:7", id: 7, projectId: 21 } } as const;
  assert.deepEqual(parseMovingTab(JSON.stringify(chat)), chat);
  assert.equal(parseMovingTab(JSON.stringify({ ...chat, window: undefined })), null);
  assert.equal(parseMovingTab(JSON.stringify({ ...chat, tab: { ...chat.tab, id: "7" } })), null);
  assert.equal(parseMovingTab(JSON.stringify({ ...chat, tab: { kind: "terminal", key: "t" } })), null);
  assert.equal(parseMovingTab(JSON.stringify({ ...chat, tab: { kind: "new" } })), null);
  assert.equal(parseMovingTab("{"), null);
});

test("受け取れるタブの型: 欄が出す種類の型だけ（新しいチャットはチャットを出す欄が受け、チャットの欄はブラウザのタブを受けない）", () => {
  install();
  assert.equal(movingMimeFor([movingMimeOf("new")], (k) => k === "chat", "kanban:1"), movingMimeOf("new"));
  const types = ["text/plain", movingMimeOf("browser")];
  assert.equal(movingMimeFor(types, (k) => k === "browser", "side:1"), movingMimeOf("browser"));
  assert.equal(movingMimeFor(types, (k) => k === "chat", "kanban:1"), null);
});

test("ほかのウィンドウの欄から落とされたタブ: この欄に開き、元のウィンドウに閉じるよう知らせる（元の欄はこのウィンドウの店に作らない）", () => {
  install();
  const bus = fakeWindows().join();
  takeMovingTab("kanban:31", { window: OTHER, panel: "cwin:win-31-chat:7", tab: { kind: "chat", key: "chat:7", id: 7, projectId: 31 } }, bus);
  assert.deepEqual(keysOf("kanban:31"), ["chat:7"]);
  assert.deepEqual([...allPanels().keys()], ["kanban:31"]);
  assert.deepEqual(bus.sent, [{ type: "tabMovedOut", payload: { window: OTHER, panel: "cwin:win-31-chat:7", key: "chat:7", dismiss: true } }]);
});

test("このウィンドウのほかの欄から落とされたタブ: 元の欄から閉じ、ほかのウィンドウには知らせない（同じ欄に落としたら閉じない）", () => {
  install();
  const bus = fakeWindows().join();
  const tab = { kind: "browser", key: "browser:1", url: "https://example.com/", title: "" } as const;
  openTab("side:32", tab);
  takeMovingTab("win:win-32-x", { window: MAIN_WINDOW_ID, panel: "side:32", tab }, bus);
  assert.deepEqual([keysOf("side:32"), keysOf("win:win-32-x")], [[], ["browser:1"]]);
  takeMovingTab("win:win-32-x", { window: MAIN_WINDOW_ID, panel: "win:win-32-x", tab }, bus);
  assert.deepEqual(keysOf("win:win-32-x"), ["browser:1"]);
  assert.deepEqual(bus.sent, []);
});

test("ほかのウィンドウへ移したタブを閉じる: 宛先がこのウィンドウのこの欄のものだけ（ほかのウィンドウに、同じ名前の欄があっても閉じない）。まだないタブは待たない（あとで戻したタブを閉じない）", () => {
  install();
  const panel = "cwin:win-41-chat:1";
  const windows = fakeWindows();
  const other = windows.join();
  onTestFinished(closeMovedOutTabs(panel, windows.join(), "このウィンドウ"));
  const open = (id: number) => openTab(panel, { kind: "chat", key: `chat:${id}`, id, projectId: 41 });
  const movedOut = (key: string, to: { window?: string; panel?: string } = {}) => other.post("tabMovedOut", { window: "このウィンドウ", panel, key, dismiss: true, ...to });
  open(1);
  open(2);
  movedOut("chat:1");
  movedOut("chat:2", { window: OTHER });
  movedOut("chat:2", { panel: "cwin:win-41-chat:2" });
  assert.deepEqual(keysOf(panel), ["chat:2"]);
  movedOut("chat:3");
  open(3);
  assert.deepEqual(keysOf(panel), ["chat:2", "chat:3"]);
});

test("受け取れるタブの型: ドラッグでやり取りしない欄は、出す種類でも受け取らない", () => {
  const surface = defineSurface({ id: "task", label: "", accepts: ["browser"], closeOnEsc: false, whenEmpty: "keep", dragAcross: false });
  useTestPanelStore({ kinds, surfaces: [surface] });
  assert.equal(movingMimeFor([movingMimeOf("browser")], () => true, "task:1"), null);
});
