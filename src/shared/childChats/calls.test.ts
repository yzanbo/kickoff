import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import type { Chat } from "@shared/chat/types";
import { childCallsOf } from "./calls";

test("呼びかけ: 子孫の回答待ちを、届いた順に、親から見た道筋を添えて集める（アーカイブした子とその下・関係のないチャットは数えない）", () => {
  const chats = [
    makeChat(2, { parent_chat_id: 1, title: "子 A" }),
    makeChat(3, { parent_chat_id: 1, title: "子 B" }),
    makeChat(4, { parent_chat_id: 2, title: "孫" }),
    makeChat(5, { parent_chat_id: 1, title: "しまった子", archived_at: "2026-01-01T00:00:00.000Z" }),
    makeChat(6, { parent_chat_id: 5, title: "しまった子の下" }),
    makeChat(9, { title: "ほかのチャット" }),
  ];
  const childrenOf = (id: number): Chat[] => chats.filter((c) => c.parent_chat_id === id);
  const ask = (id: string, chat_id: number, created_at: string) => ({ id, chat_id, created_at });
  const approvals = [ask("a3", 3, "2026-01-01T00:00:03.000Z"), ask("a4", 4, "2026-01-01T00:00:01.000Z"), ask("a4b", 4, "2026-01-01T00:00:02.000Z"), ask("a6", 6, "2026-01-01T00:00:00.000Z"), ask("a9", 9, "2026-01-01T00:00:00.000Z"), ask("a1", 1, "2026-01-01T00:00:00.000Z")];
  const calls = childCallsOf(1, childrenOf, approvals);
  assert.deepEqual(
    calls.map((c) => [c.approval.id, c.chat.id, c.path]),
    [
      ["a4", 4, ["子 A"]],
      ["a3", 3, []],
    ],
  );
  assert.deepEqual(childCallsOf(1, childrenOf, []), []);
});
