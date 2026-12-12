import assert from "node:assert/strict";
import { test } from "vitest";
import { toolBarGroupsOf } from "./toolBarGroups";
import { applyTabOrder, flatTabOrder } from "./toolBarOrder";
import { toolBarViewOrder, toolViewKeysOf } from "./toolBarViewsModel";

const tab = (name: string) => ({ tab: name, label: name, icon: name });
const ALL = [
  { key: "code", label: "コード", tabs: [tab("files"), tab("search"), tab("changes"), tab("history")] },
  { key: "notes", label: "ノート", tabs: [tab("notes")] },
  { key: "db", label: "DB", tabs: [tab("db")] },
  { key: "trash", label: "ゴミ箱", tabs: [tab("trash")] },
];
const views = (...ids: string[]) => [{ id: "browser", keepAlive: true }, ...ids.map((id) => ({ id }))];

test("toolBarViewOrder: 先頭はいつもブラウザ、その後ろは覚えた並び（並べ替えると番号も変わる）", () => {
  const all = views("files", "search", "changes", "history", "notes", "db", "trash");
  assert.deepEqual(toolBarViewOrder(all, ALL, []), ["browser", "files", "search", "changes", "history", "notes", "db", "trash"]);
  // ノートをいちばん前へ・変更を「コード」の先頭へ動かした並び
  assert.deepEqual(toolBarViewOrder(all, ALL, ["notes", "changes", "files", "search", "history"]), ["browser", "notes", "changes", "files", "search", "history", "db", "trash"]);
});

test("toolBarViewOrder: 出せない画面（共通の Git・DB など）は除いて詰め、ツールバーが描く並びと同じになる", () => {
  const common = views("notes", "trash");
  const saved = ["trash", "changes", "notes"];
  const order = toolBarViewOrder(common, ALL, saved);
  assert.deepEqual(order, ["browser", "trash", "notes"]);
  // ToolBar は出せる画面のまとまり（toolBarGroupsOf）を覚えた並びで並べて描く。いつも先頭の画面の後ろは、それと同じ
  const drawn = flatTabOrder(applyTabOrder(toolBarGroupsOf(ALL, (t) => common.some((v) => v.id === t)), saved));
  assert.deepEqual(order.slice(1), drawn);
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
