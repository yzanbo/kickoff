import assert from "node:assert/strict";
import { test } from "vitest";
import { withOverMark, withoutOverMark, type OverMarks } from "./overMarks";

const empty: OverMarks = { event: null, list: [] };
const mark = (owner: string, key: unknown, detail: unknown = null) => ({ owner, key, detail });

test("withOverMark: 新しい dragover は前の印を捨て、同じ dragover では足す（内と外の 2 つが受けたときは 2 つ）", () => {
  const first = {};
  const second = {};
  const outer = withOverMark(empty, first, mark("group", 1));
  assert.deepEqual(outer.list, [mark("group", 1)]);
  // 次の dragover で内側（行）だけが受けると、外側（グループ）の印は残らない
  const inner = withOverMark(outer, second, mark("rows", "list/3", "before"));
  assert.deepEqual(inner.list, [mark("rows", "list/3", "before")]);
  // 同じ dragover で外側も受けると、どちらにも付く（ボードのレーンの中の列とレーン）
  const both = withOverMark(inner, second, mark("lane", "p1/t:63"));
  assert.deepEqual(both.list, [mark("rows", "list/3", "before"), mark("lane", "p1/t:63")]);
  // 1 つの owner の印は 1 つ（同じ dragover でも置き換える）
  assert.deepEqual(withOverMark(both, second, mark("lane", "p1/t:64")).list, [mark("rows", "list/3", "before"), mark("lane", "p1/t:64")]);
});

test("withOverMark: 印のない受け方（null）は、新しい dragover なら前の印を捨てるだけ。同じ dragover なら何も変えない", () => {
  const first = {};
  const second = {};
  const marked = withOverMark(empty, first, mark("group", "none"));
  assert.deepEqual(withOverMark(marked, second, null), { event: second, list: [] });
  assert.equal(withOverMark(marked, first, null), marked);
});

test("withoutOverMark: owner の印を消す（key を渡すとその落とし先のときだけ）。消すものがなければ同じ物を返す", () => {
  const event = {};
  const marks = withOverMark(withOverMark(empty, event, mark("group", 2)), event, mark("lane", "a"));
  assert.deepEqual(withoutOverMark(marks, "group").list, [mark("lane", "a")]);
  assert.deepEqual(withoutOverMark(marks, "group", 2).list, [mark("lane", "a")]);
  assert.equal(withoutOverMark(marks, "group", 3), marks); // ほかの落とし先から出たときは消さない
  assert.equal(withoutOverMark(marks, "rows"), marks);
});
