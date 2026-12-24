import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import type { ChatSelection } from "./chatSelection";
import { canMoveToGroup, draggedIds, openChatMenu, parseDraggedIds, withChildChats } from "./selectionModel";

const ids = (list: readonly { id: number }[]) => list.map((c) => c.id);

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

/** picked を選んでいるときに id を右クリックし、したことを返す（まとめての・そのチャットのメニューを開く・選んだものを外す） */
function rightClick(id: number, picked: readonly number[]): string[] {
  const done: string[] = [];
  const selection: ChatSelection = {
    ids: new Set(picked),
    has: (x) => picked.includes(x),
    click: () => false,
    add: () => {},
    remove: () => done.push("外す"),
    clear: () => done.push("外す"),
    openMenu: () => done.push("まとめて"),
    menuAt: null,
    closeMenu: () => {},
  };
  openChatMenu(selection, id, { x: 0, y: 0 }, () => done.push("1 件"));
  return done;
}

test("openChatMenu: 選んでいるいくつかの 1 つならまとめてのメニュー、選んでいないものなら、選んだものを外さずに、そのチャットのメニュー", () => {
  assert.deepEqual(rightClick(3, [1, 3, 5]), ["まとめて"]);
  assert.deepEqual(rightClick(4, [1, 3, 5]), ["1 件"]);
  assert.deepEqual(rightClick(4, [3]), ["1 件"]);
  assert.deepEqual(rightClick(3, [3]), ["1 件"], "1 件だけ選んでいるなら、そのチャットのメニュー（まとめてのメニューより項目が多い）");
  assert.deepEqual(rightClick(3, []), ["1 件"]);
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
