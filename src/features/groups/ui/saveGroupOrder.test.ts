import { beforeEach, onTestFinished, test, vi } from "vitest";
import assert from "node:assert/strict";
import { deferred, settle } from "@shared/foundation/testing/async";
import { makeGroup } from "@shared/groups/testing";
import { publishServerEvent } from "@/foundation/ui/api/events";
import { readSetting } from "@/foundation/ui/storage";
import { installMemoryStorage } from "@/foundation/ui/testing/memoryStorage";
import { saveGroupOrder } from "./saveGroupOrder";
import { storage } from "./storage";
import { groupsStore } from "./stores/groups";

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

const spot = (projectId: number) => readSetting(storage.settings.ungroupedAt(projectId));

test("saveGroupOrder: 「No Chat Group」の位置だけなら、画面に覚えてコアには頼まない", async () => {
  await saveGroupOrder(1, { ids: null, spot: [1, 2] });
  assert.deepEqual(spot(1), [1, 2]);
  assert.equal(spot(2), null);
  assert.deepEqual(sent, []);
});

test("saveGroupOrder: グループの並びだけなら、「No Chat Group」の位置を変えない", async () => {
  await saveGroupOrder(1, { ids: [2, 1], spot: null });
  assert.equal(spot(1), null);
  assert.deepEqual(sent, [{ url: "/api/projects/1/groups/order", body: { ids: [2, 1] } }]);
});

test("saveGroupOrder: 両方が変わる並べ替えは、並びを保存できてから「No Chat Group」の位置を変える", async () => {
  const answer = deferred<Response>();
  answers = [answer.promise];
  const saving = saveGroupOrder(1, { ids: [2, 3, 1], spot: [] });
  assert.equal(spot(1), null);
  answer.resolve(saved());
  await saving;
  assert.deepEqual(spot(1), []);
});

test("saveGroupOrder: 答えより先に、知らせで画面の並びがそろったら、そこで「No Chat Group」の位置も変える（並びだけが変わった画面を見せない）", async () => {
  onTestFinished(() => groupsStore.drop(1));
  groupsStore.set(1, [makeGroup(1), makeGroup(2), makeGroup(3)]);
  answers = [deferred<Response>().promise];
  const saving = saveGroupOrder(1, { ids: [2, 3, 1], spot: [2] });
  // 知らせは、位置の変わったグループごとに 1 つずつ届く
  for (const [id, position] of [[2, 1], [3, 2]] as const) publishServerEvent({ type: "group", group: makeGroup(id, { position }) });
  await settle();
  assert.equal(spot(1), null);
  publishServerEvent({ type: "group", group: makeGroup(1, { position: 3 }) });
  await saving;
  assert.deepEqual(spot(1), [2]);
});

test("saveGroupOrder: 両方が変わる並べ替えに失敗したら、「No Chat Group」の位置を変えずに投げる", async () => {
  answers = [Promise.resolve(refusal())];
  await assert.rejects(saveGroupOrder(1, { ids: [2, 3, 1], spot: [] }), { message: "保存できない" });
  assert.equal(spot(1), null);
});

test("saveGroupOrder: 前の答えが届く前に、位置の変わらない並べ替えを頼むと、そのとき見えていた位置になる", async () => {
  await saveGroupOrder(1, { ids: null, spot: [1, 2] });
  const first = deferred<Response>();
  const second = deferred<Response>();
  answers = [first.promise, second.promise];
  const moving = saveGroupOrder(1, { ids: [2, 1], spot: [] });
  const staying = saveGroupOrder(1, { ids: [1, 2], spot: null });
  first.resolve(saved());
  await moving;
  assert.deepEqual(spot(1), []);
  second.resolve(saved());
  await staying;
  assert.deepEqual(spot(1), [1, 2]);
});
