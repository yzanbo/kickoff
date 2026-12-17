import assert from "node:assert/strict";
import { test } from "vitest";
import type { Chat } from "@shared/chat/types";
import { makeChat } from "@shared/chat/testing";
import { chatsOfIds } from "./knownChatHooks";
import { NO_CHATS } from "./knownChats";

test("chatsOfIds: 並びの順に引き、引けないものは入れない。同じチャットが同じ順なら前の配列のまま", () => {
  const table = new Map<number, Chat>([
    [1, makeChat(1)],
    [2, makeChat(2)],
  ]);
  const lookup = (id: number) => table.get(id);
  const first = chatsOfIds([2, 9, 1], lookup, undefined);
  assert.deepEqual(
    first.map((c) => c.id),
    [2, 1],
  );
  assert.equal(chatsOfIds([2, 9, 1], lookup, first), first);
  // 知らせで新しい行が届いたら、新しい配列
  table.set(1, makeChat(1, { title: "直した" }));
  const second = chatsOfIds([2, 1], lookup, first);
  assert.notEqual(second, first);
  assert.equal(second[1]?.title, "直した");
});

test("chatsOfIds: 引けるものがなければ、空の同じ配列", () => {
  const lookup = (): Chat | undefined => undefined;
  assert.equal(chatsOfIds([9], lookup, undefined), NO_CHATS);
  assert.equal(chatsOfIds([], lookup, [makeChat(1)]), NO_CHATS);
});
