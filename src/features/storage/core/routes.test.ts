// API のテスト: 測る順番・前の結果・まとめて消す・途中で終わったあとの知らせ（種類の中身は、持ち主の機能の storageSource.test.ts）
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "vitest";
import type { StorageKind, StorageOverview } from "@shared/storage/types";
import type { BusEvent } from "@shared/foundation/contract";
import { errorOf, setup, until } from "@/app/core/testing/testServer";
import { tempDir } from "@/foundation/core/testing/tempDir";
import { emptyMeasured, MEASURE_COST, measurePlaces, type StorageRemoveOutcome, type StorageSource } from "./index";
import { createStorageStore } from "./store";

type Setup = ReturnType<typeof setup>;

const source = (id: string, kind: StorageKind, more: Partial<StorageSource> = {}): StorageSource => ({ id, kind, cost: MEASURE_COST.data, measure: async () => emptyMeasured(), ...more });
const kindOf = (o: StorageOverview, kind: StorageKind) => o.kinds.find((k) => k.kind === kind);
const write = (file: string, bytes: number) => (fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, Buffer.alloc(bytes, 1)));

function open(sources: StorageSource[], opts: Parameters<typeof setup>[0] = {}) {
  const t = setup({ ...opts, features: ["storage"] });
  for (const s of sources) t.assembled.apis.storage.register(s);
  const events: BusEvent[] = [];
  t.k.bus.subscribe((e) => void events.push(e));
  return { ...t, events };
}
const measured = async ({ api }: Pick<Setup, "api">) => {
  await until(async () => (await api("GET /api/storage")).body.kinds.every((k) => !k.measuring), 10_000);
  return (await api("GET /api/storage")).body;
};
/** 消すものを受けて、結果を返すだけの登録 */
function removable(answers: Record<string, () => Promise<StorageRemoveOutcome>>, more: Partial<StorageSource> = {}): StorageSource {
  return source("test.items", "chats", {
    list: async () => ({ items: Object.keys(answers).map((id) => ({ id, label: `名前 ${id}`, facts: [], group: null, blocked: null, command: null, select_alone: false })) }),
    remove: (id) => answers[id](),
    ...more,
  });
}
const targets = (...ids: string[]) => ids.map((id) => ({ source: "test.items", id, label: `名前 ${id}`, mark: null }));
const removedText = (events: BusEvent[]) => events.flatMap((e) => (e.type === "storage_removed" ? [e.text] : []));

test("開くと前の結果を返して裏で測り、中にほかの登録があるフォルダは除いて数える（残りは「その他」に出る）", async () => {
  const dataDir = tempDir({ real: true });
  write(path.join(dataDir, "uploads/a"), 400_000);
  write(path.join(dataDir, "uploads/inner/b"), 200_000);
  write(path.join(dataDir, "logs/c"), 100_000);
  const t = open([source("test.uploads", "uploads", measurePlaces(() => ({ all: [path.join(dataDir, "uploads")] }))), source("test.inner", "snapshots", measurePlaces(() => ({ all: [path.join(dataDir, "uploads/inner")] })))], { dataDir });
  const first = (await t.api("POST /api/storage/open")).body;
  assert.deepEqual([kindOf(first, "uploads")?.bytes, kindOf(first, "uploads")?.measuring, first.measured_at], [null, true, null]);
  const done = await measured(t);
  const near = (kind: StorageKind, bytes: number) => assert.ok(Math.abs(kindOf(done, kind)!.bytes! - bytes) < 20_000, `${kind}: ${kindOf(done, kind)?.bytes}`);
  near("uploads", 400_000);
  near("snapshots", 200_000);
  near("other", 100_000);
  assert.ok(done.measured_at);
  const again = (await t.api("POST /api/storage/open")).body;
  assert.equal(kindOf(again, "uploads")?.bytes, kindOf(done, "uploads")?.bytes);
});

test("測れなかった種類は、前の数字のまま失敗と出し、ほかの種類は続ける。ふだんない種類は、中身があるときだけ出す", async () => {
  let fails = false;
  const one = (bytes: number) => async () => ({ ...emptyMeasured(), bytes });
  const t = open([source("test.a", "uploads", { cost: MEASURE_COST.quick, measure: async () => (fails ? Promise.reject(new Error("読めません")) : one(5)()) }), source("test.b", "notes", { measure: one(7) }), source("test.c", "replaced"), source("test.d", "folderMove", { measure: one(1) })]);
  await t.api("POST /api/storage/open");
  const before = await measured(t);
  assert.deepEqual([kindOf(before, "replaced"), kindOf(before, "folderMove")?.bytes], [undefined, 1]);
  fails = true;
  await t.api("POST /api/storage/measure", { body: {} });
  const after = await measured(t);
  assert.deepEqual([kindOf(after, "uploads")?.bytes, kindOf(after, "uploads")?.failed, kindOf(after, "notes")?.failed], [5, true, false]);
});

test("違うディスクの分は合計に入れない", async () => {
  const t = open([source("test.notes", "notes", { measure: async () => ({ ...emptyMeasured(), bytes: 3, external: [{ disk: "SSD", bytes: 10 }] }) }), source("test.notes2", "notes", { measure: async () => ({ ...emptyMeasured(), external: [{ disk: "SSD", bytes: 5 }] }) })]);
  await t.api("POST /api/storage/open");
  const notes = kindOf(await measured(t), "notes");
  assert.deepEqual([notes?.bytes, notes?.external], [3, [{ disk: "SSD", bytes: 15 }]]);
});

test("まとめて消す: 1 件が断られてもほかは消し、残ったものと理由を知らせて閉じるまで残す。片付けは最後に 1 回", async () => {
  const order: string[] = [];
  const hold = Promise.withResolvers<void>();
  const did = (id: string, outcome: StorageRemoveOutcome) => async () => (order.push(id), outcome);
  const t = open([
    removable(
      { a: did("a", { kind: "purged" }), b: async () => Promise.reject(new Error("作業中です")), c: async () => (await hold.promise, order.push("c"), { kind: "gone" }), d: did("d", { kind: "trashed", note: "コミットが残っています" }) },
      { order: (ids) => ids.toReversed(), holdCleanup: () => async () => void order.push("片付け") },
    ),
  ]);
  const res = await t.api("POST /api/storage/remove", { body: { how: "purge", targets: targets("a", "b", "c", "d"), options: [] } });
  assert.deepEqual([res.status, res.body.removal], [202, { kind: "chats", total: 4, finished: 0 }]);
  const second = await t.api("POST /api/storage/remove", { body: { how: "purge", targets: targets("a"), options: [] } });
  assert.equal(second.status, 409);
  hold.resolve();
  await until(async () => (await t.api("GET /api/storage")).body.removal === null);
  assert.deepEqual(removedText(t.events), ["3 件中 1 件を消し、1 件をゴミ箱に入れました"]);
  assert.deepEqual(order, ["d", "c", "a", "片付け"]);
  const { notice } = (await t.api("GET /api/storage")).body;
  assert.deepEqual(notice, { text: "3 件中 1 件を消し、1 件をゴミ箱に入れました", details: [{ label: "名前 d", reason: "コミットが残っています" }, { label: "名前 b", reason: "作業中です" }] });
  await t.api("POST /api/storage/notice/dismiss");
  assert.equal((await t.api("GET /api/storage")).body.notice, null);
});

test("見るだけの種類・ゴミ箱を通せない種類の「ゴミ箱に入れる」・ない登録は断る", async () => {
  const t = open([source("test.view", "uploads"), source("test.cache", "caches", { remove: async () => ({ kind: "purged" }) })]);
  const remove = async (id: string, how: "trash" | "purge") => t.api("POST /api/storage/remove", { body: { how, targets: [{ source: id, id: "x", label: "x", mark: null }], options: [] } });
  for (const res of [await remove("test.view", "purge"), await remove("test.cache", "trash"), await remove("test.ない", "purge")]) assert.deepEqual([res.status, errorOf(res)], [400, "この種類は、ここからは消せません"]);
});

test("消す前の確かめ: 見せた様子の印を返し、もうないものは除く。一覧は大きい順", async () => {
  const t = open([
    removable(
      { a: async () => ({ kind: "purged" }), b: async () => ({ kind: "purged" }) },
      {
        measure: async () => ({ ...emptyMeasured(), items: { a: { bytes: 1, freeable: null, disk: null }, b: { bytes: 9, freeable: 5, disk: null } } }),
        check: (ids) => ({ notes: [{ tone: "warning", text: "失います", items: ids }], marks: { a: "3" }, frees: { purge: "少しずつ空きます" } }),
      },
    ),
  ]);
  await t.api("POST /api/storage/open");
  await measured(t);
  assert.deepEqual((await t.api("GET /api/storage/kinds/:kind", { params: { kind: "chats" } })).body.items.map((i) => i.id), ["b", "a"]);
  const check = (await t.api("POST /api/storage/check", { body: { targets: [{ source: "test.items", id: "a" }, { source: "test.items", id: "ない" }] } })).body;
  assert.deepEqual(check.seen, [{ source: "test.items", id: "a", label: "名前 a", mark: "3" }]);
  assert.deepEqual([check.notes[0].items, check.frees.purge], [["a"], "少しずつ空きます"]);
});

test("終わるときは、いまの 1 件だけを待つ。次の起動で、残ったことを 1 回知らせ、残っていた片付けを流す", async () => {
  const first = Promise.withResolvers<StorageRemoveOutcome>();
  let cleaned = 0;
  const hold = { holdCleanup: () => async () => void cleaned++ };
  const dataDir = tempDir();
  const dbFile = path.join(dataDir, "kickoff.db");
  const t = open([removable({ a: () => first.promise, b: async () => assert.fail("終わるときに次へ進みました") }, hold)], { dataDir, dbFile });
  await t.api("POST /api/storage/remove", { body: { how: "purge", targets: targets("a", "b"), options: [] } });
  const lingering = t.assembled.features.find((f) => f.name === "storage")!.lingering!;
  await until(() => createStorageStore(t.k.db).job() !== null);
  assert.equal(lingering.count(), 1);
  const settled = lingering.settle();
  first.resolve({ kind: "purged" });
  await settled;
  await t.close();
  assert.equal(cleaned, 0);

  const next = open([removable({}, hold)], { dataDir, dbFile });
  next.startFeature("storage");
  assert.equal((await next.api("GET /api/storage")).body.notice?.text, "前に選んだ 2 件のうち、1 件がそのまま残っています");
  await until(() => createStorageStore(next.k.db).job() === null);
  assert.equal(cleaned, 1);
});
