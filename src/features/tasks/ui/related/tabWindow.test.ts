import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { answerChoices } from "@/foundation/ui/testing/askHost";
import { openDirtyDocument } from "@/foundation/ui/testing/openUnsaved";
import { openTab, panelKey, mapTabs, panelStateOf, type PanelTab } from "@/features/panel/ui";
import { testTabKind, useTestPanelStore } from "@/features/panel/ui/testing";
import { relatedSurface } from "./relatedSurface";
import type { Delivery } from "./relatedRequests";
import { relatedScope, takeInto } from "./relatedWindow";
import { canMoveOut, moveTabOut, tabWindowPanel } from "./tabWindow";
import { openItemTab, showingKeyOf, showingKeyOfItem } from "./taskItemKinds";

const place = { projectId: 1, number: 134 };
const panel = panelKey("task", relatedScope(place));
const keys = () => panelStateOf(panel).tabs.map((t) => t.key);

/** 書きかけのあるノートのタブを 1 つ開く（kept = 控えに残るか） */
function setupNote(kept: boolean) {
  const disposed: string[] = [];
  const note = testTabKind("note", { unsavedIn: (t) => (e) => e.key === t.key, dispose: (t) => void disposed.push(t.key) });
  useTestPanelStore({ kinds: [note, testTabKind("browser")], surfaces: [relatedSurface] });
  const tab: PanelTab = { key: "note:a.md", kind: "note", chatId: null, projectId: 1, path: "a.md" };
  openTab(panel, tab);
  return { tab, disposed, doc: openDirtyDocument({ key: tab.key, kept: () => kept }) };
}

test("moveTabOut: 控えに残る書きかけは聞かずに、受け取られてから元のタブを後始末なしで閉じる", async () => {
  const { tab, disposed, doc } = setupNote(true);
  let taken: (delivery: Delivery) => void = () => {};
  const send = vi.fn(() => new Promise<Delivery>((resolve) => (taken = resolve)));
  const moving = moveTabOut(panel, tab.key, send);
  await vi.waitFor(() => assert.equal(send.mock.calls.length, 1));
  assert.deepEqual(keys(), [tab.key]);
  taken("taken");
  await moving;
  assert.deepEqual(keys(), []);
  assert.deepEqual(disposed, []);
  assert.equal(doc.discarded, false);
});

test("moveTabOut: ウィンドウを開けなければ、元のタブが残る", async () => {
  const { tab } = setupNote(true);
  await moveTabOut(panel, tab.key, async () => "unopened");
  assert.deepEqual(keys(), [tab.key]);
});

test("moveTabOut: 移している間に書き足したら、元のタブも残す（移した先は、書き足す前の控えを読んでいる）", async () => {
  const { tab, doc } = setupNote(true);
  await moveTabOut(panel, tab.key, async () => {
    doc.text = "書き足し";
    return "taken";
  });
  assert.deepEqual(keys(), [tab.key]);
});

test("moveTabOut: 移している途中にもう一度頼んでも、2 回は移さない", async () => {
  const { tab } = setupNote(true);
  let taken: (delivery: Delivery) => void = () => {};
  const send = vi.fn(() => new Promise<Delivery>((resolve) => (taken = resolve)));
  const first = moveTabOut(panel, tab.key, send);
  await moveTabOut(panel, tab.key, send);
  await vi.waitFor(() => assert.equal(send.mock.calls.length, 1));
  taken("taken");
  await first;
  assert.equal(send.mock.calls.length, 1);
});

test("moveTabOut: 聞いている間に題名を保存して名前が変わったら、同じ位置の新しいタブを移す", async () => {
  const { tab, doc } = setupNote(false);
  const renamed: PanelTab = { key: "note:b.md", kind: "note", chatId: null, projectId: 1, path: "b.md" };
  doc.onSave = () => mapTabs("note", () => renamed, [panel]);
  answerChoices("0");
  const sent: string[] = [];
  await moveTabOut(panel, tab.key, async (now) => {
    sent.push(now.key);
    return "taken";
  });
  assert.deepEqual(sent, ["note:b.md"]);
  assert.deepEqual(keys(), []);
});

test("takeInto: 同じものをもう開いていて、書きかけのあるタブが来たら断る。書きかけがなければ受ける", () => {
  const { tab } = setupNote(true);
  assert.equal(takeInto(panel, 1, { tab, unsaved: true }), false);
  assert.equal(takeInto(panel, 1, { tab, unsaved: false }), true);
  assert.equal(takeInto(panel, 1, { tab: { key: "note:c.md", kind: "note", chatId: null, projectId: 1, path: "c.md" }, unsaved: true }), true);
  assert.deepEqual(keys(), [tab.key, "note:c.md"]);
});

test("canMoveOut: 外に出せるのはタスク関連ウィンドウの欄だけ（外に出したウィンドウからは、もう出さない）", () => {
  assert.equal(canMoveOut(panel), true);
  assert.equal(canMoveOut(tabWindowPanel({ ...place, id: "a-1" })), false);
  assert.equal(canMoveOut("side:1"), false);
});

test("showingKeyOf: 開いたタブと、同じものを押したときの見分けがそろう（ブラウザはページを移っても、開いたときの URL で見る）", () => {
  useTestPanelStore({ kinds: [testTabKind("browser"), testTabKind("note")], surfaces: [relatedSurface] });
  const page = { kind: "browser", url: "https://example.com/a" } as const;
  openItemTab(panel, 1, page);
  const [tab] = panelStateOf(panel).tabs;
  assert.ok(tab.kind === "browser");
  assert.equal(showingKeyOf(place, { ...tab, current: "https://example.com/b" }), showingKeyOfItem(place, page));
  assert.notEqual(showingKeyOfItem({ projectId: 1, number: 13 }, page), showingKeyOfItem(place, page));
  // 作業場所の違う同じ名前のファイルは別
  assert.notEqual(showingKeyOfItem(place, { kind: "file", worktree: null, path: "a.ts" }), showingKeyOfItem(place, { kind: "file", worktree: "/wt", path: "a.ts" }));
  // 行・ジョブが違っても、同じウィンドウ
  assert.equal(showingKeyOfItem(place, { kind: "file", worktree: null, path: "a.ts", line: 3 }), showingKeyOfItem(place, { kind: "file", worktree: null, path: "a.ts" }));
  assert.equal(showingKeyOfItem(place, { kind: "ciRun", runId: 5, jobId: 6 }), showingKeyOfItem(place, { kind: "ciRun", runId: 5 }));
});
