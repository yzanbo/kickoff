import assert from "node:assert/strict";
import { test } from "vitest";
import { findGoneChats } from "./goneChats";

function lists(open: number[], archived: number[]) {
  const read: boolean[] = [];
  const list = async (onlyArchived: boolean) => {
    read.push(onlyArchived);
    return (onlyArchived ? archived : open).map((id) => ({ id }));
  };
  return { read, list };
}

test("一覧にもアーカイブ済みにもないチャットだけを返す", async () => {
  assert.deepEqual(await findGoneChats([1, 2, 3], lists([1], [2]).list), [3]);
});

test("要らない一覧は読まない（書きかけがない・アーカイブしていないものだけで足りる）", async () => {
  const none = lists([1], []);
  assert.deepEqual(await findGoneChats([], none.list), []);
  assert.deepEqual(none.read, []);
  const open = lists([1], []);
  assert.deepEqual(await findGoneChats([1], open.list), []);
  assert.deepEqual(open.read, [false]);
});

test("一覧を読めなければ投げる（ないものとしない）", async () => {
  await assert.rejects(findGoneChats([1], () => Promise.reject(new Error("切れました"))), /切れました/);
});
