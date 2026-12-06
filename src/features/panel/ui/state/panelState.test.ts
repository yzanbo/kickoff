import assert from "node:assert/strict";
import { test } from "vitest";
import { FIRST_PANE, leavesOf, singlePane, type PaneNode } from "@/features/panel/ui/layout/paneTree";
import { splitPane } from "@/features/panel/ui/layout/paneLayout";
import type { PanelTab } from "@/features/panel/ui/panelTypes";
import { defineSurface, type SurfaceExt } from "@/features/panel/ui/surface";
import { emptyPanel as empty, focusedTabOf, isLinkedTab, panelReducer, type PanelAction, type PanelState } from "./panelState";

const chatTab = (id: number): Extract<PanelTab, { kind: "chat" }> => ({ key: `chat:${id}`, kind: "chat", id, projectId: 1, title: `チャット${id}` });
const newTab = (key: string): PanelTab => ({ key, kind: "new" });
const terminal = (key: string): PanelTab => ({ key, kind: "terminal", cwd: "/tmp", label: "tmp", projectId: 1 });

/**
 * 連動の仕組みを確かめる ext（sync の input のチャットの ID にチャットのタブをそろえ、そのタブを連動したタブとする。
 * チャットのパネルの連動の中身は chatPanel の linkedTabs.ts で確かめる）
 */
const linkExt: SurfaceExt<readonly number[]> = {
  initial: [],
  linked: (ids, tab) => tab.kind === "chat" && ids.includes(tab.id),
  sync: (tabs, ids, input) => {
    const want = input as readonly number[];
    const kept = tabs.filter((t) => t.kind !== "chat" || want.includes(t.id));
    const added = want.filter((id) => !kept.some((t) => t.kind === "chat" && t.id === id)).map(chatTab);
    const same = ids.length === want.length && ids.every((id, i) => id === want[i]);
    return { tabs: kept.length === tabs.length && added.length === 0 ? tabs : [...kept, ...added], ext: same ? ids : want };
  },
};

/** チャットのパネルのような連動する欄（whenEmpty は最後のタブを閉じたときに欄も閉じるか） */
const board = (whenEmpty: "close" | "keep" = "close") => defineSurface({ id: "kanban", label: "チャットのパネル", accepts: ["chat"], closeOnEsc: false, whenEmpty, ext: linkExt });
const emptyPanel = (tabs: readonly PanelTab[] = []) => empty(board(), tabs);
const run = (state: PanelState, ...actions: PanelAction[]) => actions.reduce((s, a) => panelReducer(s, a, board()), state);

/** 木を読みやすい文字列にする（ペインのタブ・表示中のタブ） */
function shape(node: PaneNode): string {
  if (node.type === "pane") return `${node.id}[${node.tabs.map((t) => (t === node.active ? `*${t}` : t)).join(",")}]`;
  return `${node.dir}(${node.children.map(shape).join(" ")})`;
}
const keys = (s: PanelState) => s.tabs.map((t) => t.key);

test("open: なければピントのあるペインに足して表示し、欄も開く。あればそのペインで表示する", () => {
  const s1 = run(emptyPanel(), { type: "open", tab: chatTab(1) }, { type: "open", tab: newTab("new:a") });
  assert.deepEqual(keys(s1), ["chat:1", "new:a"]);
  assert.equal(shape(s1.layout.root), `${FIRST_PANE}[chat:1,*new:a]`);
  assert.equal(s1.open, true);
  const s2 = run({ ...s1, open: false }, { type: "open", tab: chatTab(1) });
  assert.equal(shape(s2.layout.root), `${FIRST_PANE}[*chat:1,new:a]`);
  assert.equal(s2.open, true);
  // もう開いて表示しているなら同じ状態
  assert.equal(run(s2, { type: "open", tab: chatTab(1) }), s2);
});

test("open: 分けたペインにピントがあれば、自分で開くタブはそこへ入る", () => {
  const base = run(emptyPanel(), { type: "open", tab: chatTab(1) }, { type: "open", tab: chatTab(2) });
  const split = run(base, { type: "layout", change: (l) => splitPane(l, FIRST_PANE, "row", "after", "p1", "chat:2") });
  const next = run(split, { type: "open", tab: terminal("terminal:a") });
  assert.equal(shape(next.layout.root), `row(${FIRST_PANE}[*chat:1] p1[chat:2,*terminal:a])`);
});

test("open: もう開いていたタブは中身をそのままにし、reopen の中身だけ変える", () => {
  const loaded: PanelTab = { ...chatTab(1), title: "読み込んだ名前" };
  const s1 = run(emptyPanel([loaded]), { type: "open", tab: chatTab(1), reopen: { kind: "chat", fields: { focus: 42 } } });
  assert.deepEqual(s1.tabs[0], { ...loaded, focus: 42 });
});

test("show: 開いているタブを表示して欄を開く。ないタブなら同じ状態", () => {
  const s = run(emptyPanel([chatTab(1), chatTab(2)]), { type: "show", key: "chat:2" });
  assert.equal(shape(s.layout.root), `${FIRST_PANE}[chat:1,*chat:2]`);
  assert.equal(s.open, true);
  assert.equal(run(s, { type: "show", key: "zzz" }), s);
});

test("patch: その種類のタブの中身だけを変え、変わらなければ同じ状態", () => {
  const s = emptyPanel([newTab("new:a"), chatTab(1)]);
  const s1 = run(s, { type: "patch", key: "chat:1", kind: "chat", fields: { title: "実装" } });
  assert.deepEqual(s1.tabs[1], { ...chatTab(1), title: "実装" });
  assert.equal(run(s1, { type: "patch", key: "chat:1", kind: "chat", fields: { title: "実装" } }), s1);
  // 種類の違うタブ・知らないタブは変えない
  assert.equal(run(s1, { type: "patch", key: "new:a", kind: "chat", fields: { title: "x" } }), s1);
  assert.equal(run(s1, { type: "patch", key: "zzz", kind: "chat", fields: { title: "x" } }), s1);
});

test("replace: 送った新しいチャットのタブを、同じペインの同じ位置のまま、できたチャットのタブにする", () => {
  const s = run(emptyPanel([chatTab(1), newTab("new:a")]), { type: "show", key: "new:a" });
  const next = run(s, { type: "replace", key: "new:a", tab: chatTab(9) });
  assert.deepEqual(keys(next), ["chat:1", "chat:9"]);
  assert.equal(shape(next.layout.root), `${FIRST_PANE}[chat:1,*chat:9]`);
});

test("replace: 連動で先に足されていた同じチャットのタブは、置き換えるタブ 1 つにまとめる（送った直後にサーバーの知らせが先に届いたとき）", () => {
  const s = run(emptyPanel([chatTab(1), newTab("new:a")]), { type: "show", key: "new:a" }, { type: "sync", input: [1, 9] });
  assert.deepEqual(keys(s), ["chat:1", "new:a", "chat:9"]);
  const next = run(s, { type: "replace", key: "new:a", tab: chatTab(9) });
  assert.deepEqual(keys(next), ["chat:1", "chat:9"]);
  assert.equal(shape(next.layout.root), `${FIRST_PANE}[chat:1,*chat:9]`);
});

test("close: 表示中のタブを閉じたら隣のタブへ。タブがなくなったら欄も閉じる（閉じない欄もある）", () => {
  const s = run(emptyPanel([chatTab(1), chatTab(2)]), { type: "show", key: "chat:1" });
  const one = run(s, { type: "close", keys: ["chat:1"], dismiss: true });
  assert.equal(shape(one.layout.root), `${FIRST_PANE}[*chat:2]`);
  assert.equal(one.open, true);
  assert.equal(run(one, { type: "close", keys: ["chat:2"], dismiss: true }).open, false);
  assert.equal(panelReducer(one, { type: "close", keys: ["chat:2"], dismiss: true }, board("keep")).open, true);
  // 知らないタブなら同じ状態
  assert.equal(run(s, { type: "close", keys: ["zzz"], dismiss: true }), s);
});

test("closePane: 連動したタブは一覧のペインへ戻し、ほかのタブは閉じる", () => {
  const s = run(emptyPanel([terminal("terminal:a")]), { type: "sync", input: [1, 2] });
  assert.ok(isLinkedTab(s, "chat:1", board()) && !isLinkedTab(s, "terminal:a", board()));
  const split = run(s, { type: "layout", change: (l) => splitPane(l, FIRST_PANE, "row", "after", "p1", "chat:2") }, { type: "open", tab: terminal("terminal:b") });
  assert.equal(shape(split.layout.root), `row(${FIRST_PANE}[*terminal:a,chat:1] p1[chat:2,*terminal:b])`);
  const closed = run(split, { type: "closePane", paneId: "p1" });
  assert.deepEqual(keys(closed), ["terminal:a", "chat:1", "chat:2"]);
  assert.equal(shape(closed.layout.root), `${FIRST_PANE}[*terminal:a,chat:1,chat:2]`);
  // 最後の 1 つは閉じない
  assert.equal(run(closed, { type: "closePane", paneId: FIRST_PANE }), closed);
});

test("sync: 足したタブは一覧のペインへ（ピントのある分けたペインには足さない）。外れたタブは閉じる", () => {
  const s = run(emptyPanel([chatTab(1), terminal("terminal:a")]), { type: "sync", input: [1] });
  const split = run(s, { type: "layout", change: (l) => splitPane(l, FIRST_PANE, "row", "after", "p1", "terminal:a") });
  assert.equal(split.layout.focused, "p1");
  const added = run(split, { type: "sync", input: [1, 3] });
  assert.equal(shape(added.layout.root), `row(${FIRST_PANE}[*chat:1,chat:3] p1[*terminal:a])`);
  const removed = run(added, { type: "sync", input: [3] });
  assert.deepEqual(keys(removed), ["terminal:a", "chat:3"]);
  assert.equal(leavesOf(removed.layout.root).length, 2);
  // 変わらなければ同じ状態
  assert.equal(run(removed, { type: "sync", input: [3] }), removed);
});

test("setOpen: 開く・閉じる（変わらなければ同じ状態）", () => {
  const s = emptyPanel();
  const opened = run(s, { type: "setOpen", open: true });
  assert.equal(opened.open, true);
  assert.equal(run(opened, { type: "setOpen", open: true }), opened);
});

test("focusedTabOf: ピントのあるペインで表示中のタブ（分けた先のペインにピントがあればそのペインのタブ。タブがなければ undefined）", () => {
  const tabs = [chatTab(1), chatTab(2)];
  const one: PanelState = { ...empty(undefined, tabs), layout: singlePane(tabs.map((t) => t.key), "chat:1") };
  assert.equal(focusedTabOf(one)?.key, "chat:1");
  const split = { ...one, layout: splitPane(one.layout, FIRST_PANE, "row", "after", "p1", "chat:2") };
  assert.equal(focusedTabOf(split)?.key, "chat:2");
  assert.equal(focusedTabOf(empty(undefined)), undefined);
});
