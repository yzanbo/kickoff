import assert from "node:assert/strict";
import { onTestFinished, test, vi } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { deferred } from "@shared/foundation/testing/async";
import { readSetting, subscribeSetting, writeSetting } from "@/foundation/ui/storage";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { addChat, knownChat } from "@/features/chat/ui";
import { loadActiveChats } from "@/features/chat/ui/testing";
import { saveChatOrder } from "./chatOrder";
import { storage } from "./storage";

installMemoryStorage();

test("saveChatOrder: 保存できてから並び順を「手動」にする", async () => {
  const sent: { url: string; body: unknown }[] = [];
  const answer = deferred<Response>();
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return answer.promise;
  });
  writeSetting(storage.settings.order, "status");
  const saving = saveChatOrder(1, [3, 2]);
  assert.deepEqual(sent, [{ url: "/api/projects/1/chats/order", body: { ids: [3, 2] } }]);
  assert.equal(readSetting(storage.settings.order), "status");
  answer.resolve(Response.json([]));
  await saving;
  assert.equal(readSetting(storage.settings.order), "manual");
});

test("saveChatOrder: 並び順を「手動」にする前に、応答のチャットを一覧に入れる（前の手動の並びを一瞬も見せない）", async () => {
  await loadActiveChats([makeChat(2, { position: 1 }), makeChat(3, { position: 2 })]);
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json([makeChat(3, { position: 1 }), makeChat(2, { position: 2 })])));
  writeSetting(storage.settings.order, "recent");
  const positions: unknown[] = [];
  onTestFinished(subscribeSetting(storage.settings.order, () => positions.push([knownChat(3)?.position, knownChat(2)?.position])));
  await saveChatOrder(1, [3, 2]);
  assert.deepEqual(positions, [[1, 2]]);
});

test("saveChatOrder: 応答を待つ間に届いた新しい知らせ（名前・状態）は、応答の前の中身に戻さない（応答からは手動の並びだけを取り、一覧にないチャットは丸ごと入れる）", async () => {
  await loadActiveChats([makeChat(2), makeChat(3, { title: "前の名前" })]);
  const answer = deferred<Response>();
  vi.stubGlobal("fetch", () => answer.promise);
  const saving = saveChatOrder(1, [3, 2, 4]);
  addChat(makeChat(3, { title: "新しい名前", status: "running", position: 0 }));
  answer.resolve(Response.json([makeChat(3, { title: "前の名前", position: 0 }), makeChat(2, { position: 1 }), makeChat(4, { title: "一覧にない", position: 2 })]));
  await saving;
  assert.deepEqual(
    [3, 2, 4].map((id) => [knownChat(id)?.title, knownChat(id)?.status, knownChat(id)?.position]),
    [
      ["新しい名前", "running", 0],
      [makeChat(2).title, makeChat(2).status, 1],
      ["一覧にない", makeChat(4).status, 2],
    ],
  );
});

test("saveChatOrder: 保存に失敗したら、並び順を変えずにお知らせを出す（投げない）", async () => {
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ error: "保存できない" }, { status: 500 })));
  const asked = answerConfirm(null);
  writeSetting(storage.settings.order, "status");
  await saveChatOrder(1, [3, 2]);
  assert.equal(readSetting(storage.settings.order), "status");
  assert.deepEqual(
    asked.map((a) => a.title),
    ["チャットを並べ替えられませんでした"],
  );
});
