import assert from "node:assert/strict";
import { test } from "vitest";
import { AWAKE_TABS, restingTabs, touchRecent } from "./restingTabs";

const live = (...keys: string[]) => new Set(keys);

test("表示したタブを先頭に寄せ、閉じたタブを落とす。変わらなければ同じ配列", () => {
  const recent = ["b", "a"];
  assert.deepEqual(touchRecent(recent, ["c"], live("a", "b", "c")), ["c", "b", "a"]);
  assert.deepEqual(touchRecent(recent, ["a"], live("a", "b")), ["a", "b"]);
  // 閉じた b は落ちる
  assert.deepEqual(touchRecent(recent, ["a"], live("a")), ["a"]);
  // 分けたペインで 2 つ表示していれば、ペインの順で先頭に
  assert.deepEqual(touchRecent(["c", "b", "a"], ["a", "b"], live("a", "b", "c")), ["a", "b", "c"]);
  // 変わらないときは同じ物（描いている間に state を直し続けない）
  assert.equal(touchRecent(recent, ["b"], live("a", "b")), recent);
  // まだ開いていない（live にない）表示中のキーは入れない
  assert.deepEqual(touchRecent([], ["x"], live()), []);
});

test("休ませてよいタブのうち、最近の limit 件より古いものを休ませる", () => {
  const recent = ["c5", "c4", "c3", "c2", "c1"];
  const chat = (key: string) => key.startsWith("c");
  assert.deepEqual([...restingTabs(recent, chat, live("c5"), 3)].sort(), ["c1", "c2"]);
  // limit 件までは休ませない
  assert.equal(restingTabs(recent, chat, live("c5"), 5).size, 0);
});

test("休ませない種類は数に入れず、休ませもしない", () => {
  // ブラウザ・ファイルなどは数に入れない（チャットだけで 2 件まで）
  const recent = ["c3", "f1", "c2", "f2", "c1"];
  const resting = restingTabs(recent, (key) => key.startsWith("c"), live("c3"), 2);
  assert.deepEqual([...resting], ["c1"]);
});

test("表示中のタブは、古くても休ませない（分けたペインの片方を長く見ている）", () => {
  const recent = ["c4", "c3", "c2", "c1"];
  const resting = restingTabs(recent, () => true, live("c4", "c1"), 2);
  assert.deepEqual([...resting].sort(), ["c2"]);
});

test("既定は 8 件", () => {
  const recent = Array.from({ length: 10 }, (_, i) => `c${10 - i}`);
  assert.equal(AWAKE_TABS, 8);
  assert.deepEqual([...restingTabs(recent, () => true, live("c10"))].sort(), ["c1", "c2"]);
});
