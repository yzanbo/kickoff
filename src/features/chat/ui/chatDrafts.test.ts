import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { defineSettings, family, readSetting, text, writeSetting } from "@/foundation/ui/storage";
import { useTestContributions } from "@/foundation/ui/testing/contributions";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { chatsApi } from "./api/chats";
import { chatDrafts, forgetGoneChatDrafts } from "./chatDrafts";

installMemoryStorage();

const { settings } = defineSettings("chatDraftsTest", { draft: family(text(), { ids: true }) });
const write = (id: number) => writeSetting(settings.draft(id), "書きかけ");
const left = (ids: number[]) => ids.filter((id) => readSetting(settings.draft(id)) !== "");

/** 書きかけの持ち主を 1 つ登録し、チャットの一覧（アーカイブしていない・アーカイブ済み）を偽物にする */
function setup(list: (archived: boolean) => Promise<number[]>) {
  useTestContributions([chatDrafts.item({ id: "test", families: [settings.draft], forget: (id) => writeSetting(settings.draft(id), "") })]);
  const spy = vi.spyOn(chatsApi, "allChats").mockImplementation(async ({ archived = false } = {}) => (await list(archived)).map((id) => makeChat(id)));
  onTestFinished(() => spy.mockRestore());
}

test("つながったとき: もうないチャットの書きかけだけを消す（アーカイブ済みの分は残す）", async () => {
  setup(async (archived) => (archived ? [2] : [1]));
  [1, 2, 3].forEach(write);
  await forgetGoneChatDrafts();
  assert.deepEqual(left([1, 2, 3]), [1, 2]);
});

test("一覧を読めなければ、何も消さない", async () => {
  setup(async (archived) => (archived ? Promise.reject(new Error("切れました")) : [1]));
  [1, 3].forEach(write);
  await assert.rejects(forgetGoneChatDrafts());
  assert.deepEqual(left([1, 3]), [1, 3]);
});

test("一覧を読んでいる間に作ったチャットの書きかけは消さない", async () => {
  setup(async (archived) => {
    if (archived) write(9);
    return [];
  });
  write(3);
  await forgetGoneChatDrafts();
  assert.deepEqual(left([3, 9]), [9]);
});
