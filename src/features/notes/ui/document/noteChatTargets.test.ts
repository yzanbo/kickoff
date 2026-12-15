import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import type { Chat } from "@shared/chat/types";
import { useNoteChatTargets } from "./noteChatTargets";

const baseArgs = {
  projectId: 1,
  area: "notes" as const,
  file: "/repo/notes/plan.md",
  path: "plan.md",
  save: async () => true,
  noteChat: { current: null },
  openNoteChat: () => {},
};

const lookup = (chats: Chat[]) => {
  const byId = new Map(chats.map((c) => [c.id, c]));
  return (id: number) => byId.get(id);
};

test("useNoteChatTargets: いま見ているチャットが別のチャットなら「いま見ているチャット」と「ノートのチャット」の 2 つを出す", () => {
  const lookupChat = lookup([makeChat(10, { project_id: 1, title: "機能開発" })]);
  const targets = useNoteChatTargets({ ...baseArgs, attachTo: 10, viewingChatId: 10, lookupChat });
  assert.deepEqual(
    targets.chats.map((t) => t.name),
    ["いま見ているチャット", "ノートのチャット"],
  );
  assert.equal(targets.main?.titleName, "「機能開発」");
});

test("useNoteChatTargets: 真ん中でそのノートのチャット自身を見ているときは「いま見ているチャット」を重ねて出さない", () => {
  const lookupChat = lookup([
    makeChat(12, { project_id: 1, title: "計画のノート", note_path: "plan.md" }),
    makeChat(13, { project_id: 1, title: "別ノート", note_path: "other.md" }),
  ]);

  const same = useNoteChatTargets({ ...baseArgs, attachTo: 12, viewingChatId: 12, lookupChat });
  assert.equal(same.main, undefined);
  assert.deepEqual(
    same.chats.map((t) => t.name),
    ["ノートのチャット"],
  );

  // 別ノートのチャットを見ているときは重ねて出す
  const other = useNoteChatTargets({ ...baseArgs, attachTo: 13, viewingChatId: 13, lookupChat });
  assert.deepEqual(
    other.chats.map((t) => t.name),
    ["いま見ているチャット", "ノートのチャット"],
  );
});
