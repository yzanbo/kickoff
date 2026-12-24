import assert from "node:assert/strict";
import { test } from "vitest";
import { parseNamedViews, type NamedView } from "@/foundation/ui/lib/namedViews";
import { defineSettings, namedViews, readSetting, writeSetting, type StoredView } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { openStoredViews } from "./useNamedViews";

installMemoryStorage();

type State = { n: number };

const { views: setting } = defineSettings("test", { views: namedViews([]) }).settings;
const view = (id: string, n = 0): StoredView => ({ id, name: `v${id}`, state: { n } });
/** 中身の読めないビュー（n が数でない） */
const unreadable: StoredView = { id: "x", name: "読めない", state: { n: "?" } };
const parse = (list: readonly NamedView[]) => parseNamedViews(list, (state): State | undefined => (typeof (state as State).n === "number" ? { n: (state as State).n } : undefined));

/** 画面を描いたとき（useNamedViews と同じく、いまの一覧を読んで操作を作る） */
const render = () => openStoredViews(setting, readSetting(setting), parse);

test("openStoredViews: 描いたあとに足したビューも、読めないビューも残る", () => {
  const drawn = [view("1"), unreadable, view("2")];
  const edits: [string, (list: ReturnType<typeof render>) => void, readonly StoredView[]][] = [
    ["名前の変更", (l) => l.rename("1", "a"), [{ ...view("1"), name: "a" }, unreadable, view("2"), view("3")]],
    ["上書き", (l) => l.update("2", { n: 9 }), [view("1"), unreadable, view("2", 9), view("3")]],
    ["削除", (l) => l.remove("1"), [unreadable, view("2"), view("3")]],
    ["並べ替え", (l) => l.move("2", "1", "before"), [view("2"), view("1"), unreadable, view("3")]],
  ];
  for (const [name, edit, expected] of edits) {
    writeSetting(setting, drawn);
    const list = render();
    assert.deepEqual(list.views, [view("1"), view("2")]);
    // 描いたあとに、別のウィンドウで足す
    writeSetting(setting, [...drawn, view("3")]);
    edit(list);
    assert.deepEqual(readSetting(setting), expected, name);
  }
});

test("openStoredViews: 新しいビューは、描いたあとに足したビューの後ろに足す", () => {
  writeSetting(setting, [view("1"), unreadable]);
  const list = render();
  writeSetting(setting, [view("1"), unreadable, view("3")]);
  const id = list.save("新しいビュー", { n: 5 });
  assert.deepEqual(readSetting(setting), [view("1"), unreadable, view("3"), { id, name: "新しいビュー", state: { n: 5 } }]);
});
