import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { setAskHost, type AskRequest } from "@/foundation/ui/kit/ask";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { chatsApi } from "./api/chats";
import type { CommandContext } from "@/foundation/ui/commands";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { CHAT_COMMAND_ACTIONS, chatCommands, chatRenameRequests, runChatCommand, shownChatSources } from "./chatCommands";
import { knownChatsForStore } from "./store/knownChats";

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
  const settled: number[] = [];
  const onSettled = (done: readonly { id: number }[]) => void settled.push(...done.map((c) => c.id));
  assert.equal(runChatCommand("archive", makeChat(1), { bulk: [makeChat(1), makeChat(2, { archived_at: "2026-12-01T00:00:00Z" }), makeChat(3)], onSettled }), true);
  await settle();
  assert.equal(asked.length, 1);
  assert.deepEqual(archived, [1, 3]);
  // もうアーカイブ済みのものも、済んだものとして渡す
  assert.deepEqual(settled, [1, 2, 3]);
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

test("⌘K の行の相手: いま見ているチャット（shownChatSources）の名前を添え、選ぶとそのチャットに効かせる。見ていない・アーカイブ済みに効かない操作は出さない", async () => {
  const answers = answerAll("新しい名前");
  let shown: number | null = null;
  useTestContributions([shownChatSources.item({ id: "test", shownChatId: () => shown })]);
  for (const chat of [makeChat(1, { title: "ログインを直す" }), makeChat(2, { title: "古いチャット", archived_at: "2026-12-01T00:00:00Z" })]) {
    knownChatsForStore.remember(chat);
    onTestFinished(() => knownChatsForStore.forget(chat.id));
  }
  const ctx: CommandContext = { window: "main", route: null, projectId: 1 };
  const names = () => CHAT_COMMAND_ACTIONS.map((a) => chatCommands[a].paletteTarget?.(ctx)?.name ?? null);
  assert.deepEqual(names(), [null, null, null]);
  shown = 1;
  assert.deepEqual(names(), ["ログインを直す", "ログインを直す", "ログインを直す"]);
  shown = 2;
  assert.deepEqual(names(), [null, "古いチャット", null]);
  // 選んだら、添えたチャットに効かせる（そのあと見ているチャットが変わっても）
  shown = 1;
  const rename = chatCommands.rename.paletteTarget?.(ctx);
  shown = null;
  rename?.run();
  await settle();
  assert.deepEqual(answers.renamed, [[1, "新しい名前"]]);
  // キーも、いま見ているチャットに効かせる（見ていなければ走らせない）
  assert.equal(chatCommands.archive.run(ctx), false);
  shown = 1;
  assert.notEqual(chatCommands.archive.run(ctx), false);
  await settle();
  assert.deepEqual(answers.archived, [1]);
});
