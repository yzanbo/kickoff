import { beforeEach, test, vi } from "vitest";
import assert from "node:assert/strict";
import { deferred } from "@shared/foundation/testing/async";
import { readSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { saveGroupOrder } from "./saveGroupOrder";
import { storage } from "./storage";

installMemoryStorage();

/** コアに頼んだ保存（通信だけを差し替える。answers の順に答え、なければ成功） */
let sent: { url: string; body: unknown }[] = [];
let answers: Promise<Response>[] = [];
beforeEach(() => {
  sent = [];
  answers = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) });
    return answers.shift() ?? Promise.resolve(saved());
  });
});

const saved = () => Response.json([]);
const refusal = () => Response.json({ error: "保存できない" }, { status: 500 });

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

test("saveGroupOrder: 両方が変わる並べ替えは、並びを保存できてから「No Chat Group」の位置を変える", async () => {
  const answer = deferred<Response>();
  answers = [answer.promise];
  const saving = saveGroupOrder(1, { ids: [2, 3, 1], ungroupedAt: 0 });
  assert.equal(ungroupedAt(1), -1);
  answer.resolve(saved());
  await saving;
  assert.equal(ungroupedAt(1), 0);
});

test("saveGroupOrder: 両方が変わる並べ替えに失敗したら、「No Chat Group」の位置を変えずに投げる", async () => {
  answers = [Promise.resolve(refusal())];
  await assert.rejects(saveGroupOrder(1, { ids: [2, 3, 1], ungroupedAt: 0 }), { message: "保存できない" });
  assert.equal(ungroupedAt(1), -1);
});

test("saveGroupOrder: 前の答えが届く前に、位置の変わらない並べ替えを頼むと、そのとき見えていた位置になる", async () => {
  await saveGroupOrder(1, { ids: null, ungroupedAt: 2 });
  const first = deferred<Response>();
  const second = deferred<Response>();
  answers = [first.promise, second.promise];
  const moving = saveGroupOrder(1, { ids: [2, 1], ungroupedAt: 0 });
  const staying = saveGroupOrder(1, { ids: [1, 2], ungroupedAt: null });
  first.resolve(saved());
  await moving;
  assert.equal(ungroupedAt(1), 0);
  second.resolve(saved());
  await staying;
  assert.equal(ungroupedAt(1), 2);
});
