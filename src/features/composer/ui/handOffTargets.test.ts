import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import type { Chat } from "@shared/chat/types";
import type { HandOffPlace } from "@/features/attachments/ui";
import { innerChatHandOff, innerChatPathHandOff, otherChatHandOff, thisChatHandOff, thisChatPathHandOff } from "./handOffTargets";

const at = (mainChat: Chat | null, viewing = false, inner: HandOffPlace["inner"] = null): HandOffPlace => ({ mainChat, inner, viewing });

test("thisChatHandOff・thisChatPathHandOff: 足す先がなければ出さず、ツールパネル（viewing）だけ「いま見ているチャットに追加」にする", () => {
  assert.equal(thisChatHandOff.label(at(null)), null);
  assert.equal(thisChatPathHandOff.label(at(null)), null);
  assert.equal(thisChatHandOff.label(at(makeChat(1), false)), "このチャットに追加");
  assert.equal(thisChatPathHandOff.label(at(makeChat(1), false)), "パスをこのチャットに追加");
  assert.equal(thisChatHandOff.label(at(makeChat(1), true)), "いま見ているチャットに追加");
  assert.equal(thisChatPathHandOff.label(at(makeChat(1), true)), "パスをいま見ているチャットに追加");
});

test("innerChatHandOff・otherChatHandOff: 中のチャット・ほかのチャットの言葉", () => {
  const inner = { chat: makeChat(2), name: "子チャット" };
  assert.equal(innerChatHandOff.label(at(makeChat(1), true, inner)), "子チャットに追加");
  assert.equal(innerChatPathHandOff.label(at(makeChat(1), true, inner)), "パスを子チャットに追加");
  assert.equal(otherChatHandOff.label(at(null)), "チャットに追加");
  assert.equal(otherChatHandOff.label(at(makeChat(1), true)), "ほかのチャットに追加");
});
