import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import type { ReturnedDraft } from "@shared/chat/returnedDraft";
import { makeChat } from "@shared/chat/testing";
import { publishServerEvent } from "@/foundation/ui/api/events";
import { defineSettings, family, readSetting, text, writeSetting } from "@/foundation/ui/storage";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { chatsApi } from "./api/chats";
import { chatDrafts, forgetGoneChatDrafts, startChatDraftCleanup } from "./chatDrafts";

installMemoryStorage();

const { settings } = defineSettings("chatDraftsTest", { draft: family(text(), { ids: true }) });
const write = (id: number) => writeSetting(settings.draft(id), "書きかけ");
const none = async () => [];
const left = (ids: number[]) => ids.filter((id) => readSetting(settings.draft(id)) !== "");

/** 書きかけの持ち主を 1 つ登録し、チャットの一覧（アーカイブしていない・アーカイブ済み）を偽物にする */
function setup(list: (archived: boolean) => Promise<number[]>, more: { marks?: boolean } = {}) {
  useTestContributions([chatDrafts.item({ id: "test", families: [settings.draft], forget: (id) => writeSetting(settings.draft(id), ""), ...more })]);
  const spy = vi.spyOn(chatsApi, "allChats").mockImplementation(async ({ archived = false } = {}) => (await list(archived)).map((id) => makeChat(id)));
  onTestFinished(() => spy.mockRestore());
}

test("つながったとき: もうないチャットの書きかけだけを消す（アーカイブ済みの分は残す）", async () => {
  setup(async (archived) => (archived ? [2] : [1]));
  [1, 2, 3].forEach(write);
  await forgetGoneChatDrafts(none);
  assert.deepEqual(left([1, 2, 3]), [1, 2]);
});

test("印に数えない持ち主（marks: false）の書きかけも、もうないチャットの分を消す", async () => {
  setup(async (archived) => (archived ? [] : [1]), { marks: false });
  [1, 3].forEach(write);
  await forgetGoneChatDrafts(none);
  assert.deepEqual(left([1, 3]), [1]);
});

test("一覧を読めなければ、何も消さない", async () => {
  setup(async (archived) => (archived ? Promise.reject(new Error("切れました")) : [1]));
  [1, 3].forEach(write);
  await assert.rejects(forgetGoneChatDrafts(none));
  assert.deepEqual(left([1, 3]), [1, 3]);
});

test("一覧を読んでいる間に作ったチャットの書きかけは消さない", async () => {
  setup(async (archived) => {
    if (archived) write(9);
    return [];
  });
  write(3);
  await forgetGoneChatDrafts(none);
  assert.deepEqual(left([3, 9]), [9]);
});

test("取りやめて消えたチャットの書きかけは、戻す内容をどのウィンドウも受け取っていない間は残す（読めなければ何も消さない）", async () => {
  setup(async () => []);
  [3, 5].forEach(write);
  await assert.rejects(forgetGoneChatDrafts(() => Promise.reject(new Error("切れました"))));
  assert.deepEqual(left([3, 5]), [3, 5]);
  await forgetGoneChatDrafts(async () => [5]);
  assert.deepEqual(left([3, 5]), [5]);
});

test("消えた知らせでは、先に戻す内容が届いたチャットの書きかけを残し、ほかは消す", () => {
  setup(none);
  onTestFinished(startChatDraftCleanup({ sweeps: false }));
  [3, 5].forEach(write);
  const draft = { id: 1, project_id: 7, chat_id: null, body: { text: "", attachments: [], new_chat: { from_chat_id: 5 } } } as unknown as ReturnedDraft;
  publishServerEvent({ type: "returned_draft", draft });
  for (const id of [3, 5]) publishServerEvent({ type: "chat_deleted", id, project_id: 7 });
  assert.deepEqual(left([3, 5]), [5]);
});
