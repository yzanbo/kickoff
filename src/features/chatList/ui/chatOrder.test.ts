import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { deferred } from "@shared/foundation/testing/async";
import { readSetting, writeSetting } from "@/foundation/ui/storage";
import { answerConfirm } from "@/foundation/ui/testing/askHost";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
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
