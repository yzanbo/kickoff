import { beforeEach, test, vi } from "vitest";
import assert from "node:assert/strict";
import { readSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { saveGroupOrder } from "./saveGroupOrder";
import { storage } from "./storage";

installMemoryStorage();

/** コアに頼んだ保存（通信だけを差し替える） */
let sent: { url: string; body: unknown }[] = [];
beforeEach(() => {
  sent = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return Promise.resolve(Response.json([]));
  });
});

const ungroupedAt = (projectId: number) => readSetting(storage.settings.ungroupedAt(projectId));

test("saveGroupOrder: 「No Chat Group」の位置だけなら、画面に覚えてコアには頼まない", async () => {
  await saveGroupOrder(1, { ids: null, ungroupedAt: 2 });
  assert.equal(ungroupedAt(1), 2);
  assert.equal(ungroupedAt(2), -1);
  assert.deepEqual(sent, []);
});

test("saveGroupOrder: グループの並びだけなら、「No Chat Group」の位置を変えない", async () => {
  await saveGroupOrder(1, { ids: [2, 1], ungroupedAt: null });
  assert.equal(ungroupedAt(1), -1);
  assert.deepEqual(sent, [{ url: "/api/projects/1/groups/order", body: { ids: [2, 1] } }]);
});
