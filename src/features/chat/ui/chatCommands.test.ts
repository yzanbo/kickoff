import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { setAskHost, type AskRequest } from "@/foundation/ui/kit/ask";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { chatsApi } from "./api/chats";
import { chatRenameRequests, runChatCommand } from "./chatCommands";

installMemoryStorage();

/** ダイアログを答え（確かめは実行・名前は answer）、出た依頼と API に渡したものを覚える */
function answerAll(answer = "") {
  const asked: AskRequest[] = [];
  setAskHost((req) => {
    asked.push(req);
    if (req.kind === "confirm") req.resolve(true, (req.checks ?? []).map(() => false), "");
    if (req.kind === "prompt") req.resolve(answer, [], "");
  });
  const archived: number[] = [];
  const renamed: [number, string][] = [];
  const archive = vi.spyOn(chatsApi, "archiveChat").mockImplementation(async (id) => (archived.push(id), makeChat(id)));
  const rename = vi.spyOn(chatsApi, "renameChat").mockImplementation(async (id, title) => (renamed.push([id, title]), makeChat(id)));
  onTestFinished(() => {
    setAskHost(undefined);
    archive.mockRestore();
    rename.mockRestore();
  });
  return { asked, archived, renamed };
}

/** 頼んだ API が終わるまで待つ（確かめのダイアログと API の後ろに続く処理） */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

test("runChatCommand: アーカイブは確かめてから。一緒に選んだものも、アーカイブ済みを飛ばしてまとめる。全部アーカイブ済みなら何もしない", async () => {
  const { asked, archived } = answerAll();
  assert.equal(runChatCommand("archive", makeChat(1), { bulk: [makeChat(1), makeChat(2, { archived_at: "2026-12-01T00:00:00Z" }), makeChat(3)] }), true);
  await settle();
  assert.equal(asked.length, 1);
  assert.deepEqual(archived, [1, 3]);
  assert.equal(runChatCommand("archive", makeChat(4, { archived_at: "2026-12-01T00:00:00Z" })), false);
  assert.equal(runChatCommand("newChild", makeChat(4, { archived_at: "2026-12-01T00:00:00Z" })), false);
  await settle();
  assert.equal(asked.length, 1);
});

test("runChatCommand: 名前は行の欄 → 見出し・子チャットの系譜の行 → どちらもなければ名前を聞くダイアログ（前後の空白は除く）", async () => {
  const { asked, renamed } = answerAll("  新しい名前 ");
  const calls: string[] = [];
  runChatCommand("rename", makeChat(1), { rename: () => calls.push("row") });
  const off = chatRenameRequests.add((id) => (id === 2 ? void calls.push("header 2") : false));
  onTestFinished(off);
  runChatCommand("rename", makeChat(2));
  assert.deepEqual(calls, ["row", "header 2"]);
  assert.equal(asked.length, 0);
  runChatCommand("rename", makeChat(3, { title: "元の名前" }));
  await settle();
  assert.equal(asked.length, 1);
  assert.equal(asked[0]?.kind === "prompt" && asked[0].initial, "元の名前");
  assert.deepEqual(renamed, [[3, "新しい名前"]]);
});
