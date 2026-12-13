import assert from "node:assert/strict";
import { test } from "vitest";
import { applyTabOrder } from "./toolBarOrder";
import { toolBarGroupsOf, toolBarOpening, toolBarViewOrder, toolViewKeysOf } from "./toolBarViewsModel";

const tab = (name: string) => ({ tab: name });
const ALL = [
  { key: "code", label: "コード", tabs: [tab("files"), tab("search"), tab("changes"), tab("history")] },
  { key: "notes", label: "ノート", tabs: [tab("notes")] },
  { key: "db", label: "DB", tabs: [tab("db")] },
  { key: "trash", label: "ゴミ箱", tabs: [tab("trash")] },
];
const views = (...ids: string[]) => [{ id: "browser", keepAlive: true }, ...ids.map((id) => ({ id }))];
/** ToolBar と ⌘K が数える並び（覚えた並びでまとまりを並べてから、いつも先頭の画面の後ろにつなぐ） */
const orderOf = (shown: readonly { id: string; keepAlive?: boolean }[], saved: readonly string[]) => {
  const { own, toolBar } = toolBarGroupsOf(shown, ALL);
  return toolBarViewOrder(own, applyTabOrder(toolBar, saved));
};

test("toolBarGroupsOf: 出せない画面を除いたまとまり（中身がなくなったまとまりは出さない）と、いつも先頭の画面", () => {
  const { own, toolBar } = toolBarGroupsOf(views("notes", "files", "history"), ALL);
  assert.deepEqual(own.map((v) => v.id), ["browser"]);
  assert.deepEqual(
    toolBar.map((g) => [g.key, g.tabs.map((t) => t.tab)]),
    [
      ["code", ["files", "history"]],
      ["notes", ["notes"]],
    ],
  );
  // まとまりの名前などは、そのまま残す（ToolBar が描く）
  assert.equal(toolBar[0].label, "コード");
});

test("toolBarViewOrder: 先頭はいつもブラウザ、その後ろは覚えた並び（並べ替えると番号も変わる）", () => {
  const all = views("files", "search", "changes", "history", "notes", "db", "trash");
  assert.deepEqual(orderOf(all, []), ["browser", "files", "search", "changes", "history", "notes", "db", "trash"]);
  // ノートをいちばん前へ・変更を「コード」の先頭へ動かした並び
  assert.deepEqual(orderOf(all, ["notes", "changes", "files", "search", "history"]), ["browser", "notes", "changes", "files", "search", "history", "db", "trash"]);
});

test("toolBarViewOrder: 出せない画面（共通の Git・DB など）は除いて詰める", () => {
  assert.deepEqual(orderOf(views("notes", "trash"), ["trash", "changes", "notes"]), ["browser", "trash", "notes"]);
});

test("toolBarOpening: 既定の動きが別ウィンドウならツールパネルの別ウィンドウに開き、もう一度押して閉じるのはメインのウィンドウの欄だけ", () => {
  const main = { inWindow: false, held: false, buttonAction: "toggle", canPopout: true } as const;
  assert.deepEqual(toolBarOpening(main), { opensWindow: false, closesOnRepeat: true });
  assert.deepEqual(toolBarOpening({ ...main, buttonAction: "window" }), { opensWindow: true, closesOnRepeat: false });
  // 別ウィンドウを開けない（ブラウザで開いた）ときは、既定の動きが別ウィンドウでも欄で開いて閉じる
  assert.deepEqual(toolBarOpening({ ...main, buttonAction: "window", canPopout: false }), { opensWindow: false, closesOnRepeat: true });
  // ツールパネルを別ウィンドウへ移している間は、そのウィンドウを切り替えるだけ
  assert.deepEqual(toolBarOpening({ ...main, held: true }), { opensWindow: false, closesOnRepeat: false });
  // ツールパネルの別ウィンドウの中は、既定の動きによらず切り替えるだけ
  assert.deepEqual(toolBarOpening({ ...main, inWindow: true, buttonAction: "window" }), { opensWindow: false, closesOnRepeat: false });
});

test("toolViewKeysOf: 9 番目までは ⌘ と番号、付けたキー、開くだけのほかの操作のキーは押すと閉じるときは添えない", () => {
  const nth = ["⌘1", "⌘2", "⌘3", "⌘4", "⌘5", "⌘6", "⌘7", "⌘8", "⌘9"];
  assert.deepEqual(toolViewKeysOf({ nth, at: 3, own: [], open: [], closes: false }), ["⌘4"]);
  assert.deepEqual(toolViewKeysOf({ nth, at: 2, own: ["⌃⌥S"], open: ["⇧⌘F"], closes: false }), ["⌘3", "⌃⌥S", "⇧⌘F"]);
  assert.deepEqual(toolViewKeysOf({ nth, at: 2, own: [], open: ["⇧⌘F"], closes: true }), ["⌘3"]);
  // 10 番目から後ろは番号のキーがない・⌘1〜⌘9 を外していれば番号は出ない
  assert.deepEqual(toolViewKeysOf({ nth, at: 9, own: [], open: [], closes: false }), []);
  assert.deepEqual(toolViewKeysOf({ nth: [], at: 0, own: [], open: [], closes: false }), []);
  // 修飾キーの組を 2 つ付けていれば、どちらの組の同じ位置も
  const two = [...nth, "⌃⌥1", "⌃⌥2", "⌃⌥3", "⌃⌥4", "⌃⌥5", "⌃⌥6", "⌃⌥7", "⌃⌥8", "⌃⌥9"];
  assert.deepEqual(toolViewKeysOf({ nth: two, at: 1, own: [], open: [], closes: false }), ["⌘2", "⌃⌥2"]);
});
