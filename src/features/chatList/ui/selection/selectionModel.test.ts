import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { canMoveToGroup, draggedIds, parseDraggedIds, topmostChats, withChildChats } from "./selectionModel";

// 1 ─ 2 ─ 3（孫）、1 ─ 4、5 は別の家系
const parents = new Map<number, number | null>([
  [1, null],
  [2, 1],
  [3, 2],
  [4, 1],
  [5, null],
]);
const parentOf = (id: number) => parents.get(id) ?? null;
const ids = (list: readonly { id: number }[]) => list.map((c) => c.id);

test("topmostChats: 先祖も選んでいる子孫は除く（間の先祖を選んでいなくても）", () => {
  assert.deepEqual(ids(topmostChats([1, 3, 4, 5].map((id) => makeChat(id)), parentOf)), [1, 5]);
  assert.deepEqual(ids(topmostChats([3, 2].map((id) => makeChat(id)), parentOf)), [2]);
});

test("topmostChats: 先祖を選んでいなければ子チャットも残す", () => {
  assert.deepEqual(ids(topmostChats([3, 4, 5].map((id) => makeChat(id)), parentOf)), [3, 4, 5]);
  assert.deepEqual(topmostChats([], parentOf), []);
});

test("canMoveToGroup: 同じプロジェクトのチャットだけのとき（子チャットが混ざっても移せる。親から外して入れる）", () => {
  assert.equal(canMoveToGroup([makeChat(1), makeChat(5)]), true);
  assert.equal(canMoveToGroup([makeChat(1), makeChat(2, { parent_chat_id: 1 })]), true);
  assert.equal(canMoveToGroup([makeChat(1), makeChat(5, { project_id: 2 })]), false);
  assert.equal(canMoveToGroup([]), false);
});

test("draggedIds: 選んでいるもの（2 つ以上）をつかめば選んだものすべて（つかんだものが先頭）、ほかはつかんだものだけ", () => {
  assert.deepEqual(draggedIds(3, new Set([1, 3, 5])), [3, 1, 5]);
  assert.deepEqual(draggedIds(4, new Set([1, 3, 5])), [4]);
  assert.deepEqual(draggedIds(3, new Set([3])), [3]);
  assert.deepEqual(draggedIds(3, undefined), [3]);
});

test("withChildChats: 子チャットをそのプロジェクトの後ろに足す（元の一覧は変えない）", () => {
  const roots = { 1: [makeChat(1)], 2: [makeChat(5, { project_id: 2 })] };
  const children = new Map([
    [1, [makeChat(2, { parent_chat_id: 1 })]],
    [9, [makeChat(7, { project_id: 3, parent_chat_id: 9 })]],
  ]);
  const out = withChildChats(roots, children);
  assert.deepEqual(ids(out[1]), [1, 2]);
  assert.deepEqual(ids(out[2]), [5]);
  assert.deepEqual(ids(out[3]), [7]);
  assert.deepEqual(ids(roots[1]), [1]);
});

test("parseDraggedIds: 「,」でつないだチャットの ID を読み、ID でないものが混ざれば undefined", () => {
  assert.deepEqual(parseDraggedIds("7,3,12"), [7, 3, 12]);
  assert.deepEqual(parseDraggedIds("5"), [5]);
  assert.equal(parseDraggedIds(""), undefined);
  assert.equal(parseDraggedIds("7,x"), undefined);
  assert.equal(parseDraggedIds("0"), undefined);
  assert.equal(parseDraggedIds("1.5"), undefined);
});
