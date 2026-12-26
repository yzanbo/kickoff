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
import { createStorageStore, type JobTarget } from "./store";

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
  assert.equal(t.assembled.workBeforeQuit(), 0);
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
  // 利用者が終えるときは、残りの全部と、そのあとの片付けが済むまで待つ
  assert.equal(t.assembled.workBeforeQuit(), 3);
  assert.equal((await t.call("GET", "/api/status")).body.work_before_quit, 3);
  assert.equal(lingering.count(), 1);
  const settled = lingering.settle();
  first.resolve({ kind: "purged" });
  await settled;
  await t.close();
  assert.equal(cleaned, 0);

  const next = open([removable({ b: async () => assert.fail("起動しただけで消しました") }, hold)], { dataDir, dbFile });
  next.startFeature("storage");
  const text = "前に選んだ 2 件のうち、1 件がそのまま残っています";
  await until(async () => (await next.api("GET /api/storage")).body.notice?.text === text);
  await until(() => createStorageStore(next.k.db).job() === null);
  assert.equal(cleaned, 1);
  // 画面の隅で知らせるのは 1 回だけ。ストレージの画面には、閉じるまで残す
  assert.equal((await next.api("POST /api/storage/notice/announce")).body.text, text);
  assert.equal((await next.api("POST /api/storage/notice/announce")).body.text, null);
  assert.equal((await next.api("GET /api/storage")).body.notice?.text, text);
});

test("外付けのディスクが外れている間は、前に測った大きさのまま出す（0 にしない）", async () => {
  const dir = "/Volumes/つないでいないテスト用のディスク/notes";
  const t = open([source("test.notes", "notes", measurePlaces(() => ({ [dir]: [dir], ほか: ["/Volumes/つないでいないテスト用のディスク/初めて"] })))]);
  createStorageStore(t.k.db).results.save("test.notes", new Date().toISOString(), { ...emptyMeasured(), items: { [dir]: { bytes: 500, freeable: null, disk: "つないでいないテスト用のディスク" } } });
  await t.api("POST /api/storage/measure", { body: {} });
  const notes = kindOf(await measured(t), "notes");
  assert.deepEqual([notes?.bytes, notes?.external, notes?.failed], [0, [{ disk: "つないでいないテスト用のディスク", bytes: 500 }], false]);
});

/** 前の起動で途中になったことにして起動し、知らせの文を返す */
async function noticeAfter(targets: Pick<JobTarget, "id" | "state" | "trash_id">[], sources: StorageSource[]): Promise<string | undefined> {
  const t = open(sources);
  const store = createStorageStore(t.k.db);
  store.saveJob({ kind: "chats", how: "purge", options: [], cleanups: [], targets: targets.map((x) => ({ source: "test.items", label: x.id, mark: null, outcome: null, ...x })) });
  t.startFeature("storage");
  await until(() => store.job() === null);
  return store.notice()?.text;
}

test("途中で終わったあとの起動: 覚えではなく、いまの実物と比べて残りを数える", async () => {
  const none = async (): Promise<StorageRemoveOutcome> => ({ kind: "gone" });
  // 消し終えたのに、覚えを書く前に終わったもの（a）は数えない
  assert.equal(await noticeAfter([{ id: "a", state: "purging", trash_id: null }, { id: "b", state: "waiting", trash_id: null }], [removable({ b: none })]), "前に選んだ 2 件のうち、1 件がそのまま残っています");
  assert.equal(await noticeAfter([{ id: "a", state: "purging", trash_id: null }], [removable({})]), undefined);
  assert.equal(await noticeAfter([{ id: "a", state: "purging", trash_id: null }], [removable({ a: none })]), "前に選んだ 1 件のうち、1 件は途中まで消えていることがあります（残りは、もう一度選ぶと消せます）");
});

test("全部を 1 度に受ける登録: 1 件済むたびに進みを出し、終わるときに手を付けていないものは、次の起動で残りとして知らせる", async () => {
  const step = Promise.withResolvers<void>();
  let stopped = false;
  const together: Partial<StorageSource> = {
    remove: undefined,
    removeMany: async (ids, { signal, onDone }) => {
      onDone(ids[0], { kind: "purged" });
      await step.promise;
      stopped = signal.aborted;
      return new Map([[ids[0], { kind: "purged" }]]);
    },
  };
  const t = open([removable({ a: async () => ({ kind: "gone" }), b: async () => ({ kind: "gone" }) }, together)]);
  await t.api("POST /api/storage/remove", { body: { how: "purge", targets: targets("a", "b"), options: [] } });
  await until(async () => (await t.api("GET /api/storage")).body.removal?.finished === 1);
  const settled = t.assembled.features.find((f) => f.name === "storage")!.lingering!.settle();
  step.resolve();
  await settled;
  assert.equal(stopped, true);
  assert.deepEqual(createStorageStore(t.k.db).job()?.targets.map((x) => x.state), ["done", "waiting"]);
});

test("進みを表に書けなくても（ディスクがいっぱい）、最後まで消して結果を知らせる", async () => {
  const removed: string[] = [];
  const t = open([removable({ a: async () => (removed.push("a"), { kind: "purged" }), b: async () => (removed.push("b"), { kind: "kept", reason: "作業中" }) })]);
  t.k.db.exec("CREATE TRIGGER full BEFORE UPDATE ON storage_job BEGIN SELECT RAISE(ABORT, 'database or disk is full'); END");
  await t.api("POST /api/storage/remove", { body: { how: "purge", targets: targets("a", "b"), options: [] } });
  await until(async () => (await t.api("GET /api/storage")).body.removal === null);
  assert.deepEqual(removed, ["a", "b"]);
  assert.deepEqual((await t.api("GET /api/storage")).body.notice?.details, [{ label: "名前 b", reason: "作業中" }]);
});

test("測った結果を保存できない種類があっても、ほかの種類を測り終え、もう一度測れる", async () => {
  const t = open([source("test.a", "uploads", { cost: MEASURE_COST.quick }), source("test.b", "notes", { measure: async () => ({ ...emptyMeasured(), bytes: 7 }) })]);
  t.k.db.exec("CREATE TRIGGER broken BEFORE INSERT ON storage_results WHEN NEW.id = 'test.a' BEGIN SELECT RAISE(ABORT, 'disk I/O error'); END");
  await t.api("POST /api/storage/open");
  assert.equal(kindOf(await measured(t), "notes")?.bytes, 7);
  t.k.db.exec("DROP TRIGGER broken");
  await t.api("POST /api/storage/measure", { body: {} });
  assert.equal(kindOf(await measured(t), "uploads")?.bytes, 0);
});

test("残ったものは、見えているウィンドウが受け取るまで覚えておく。全部消えたら覚えない", async () => {
  const t = open([removable({ a: async () => ({ kind: "purged" }), b: async () => ({ kind: "kept", reason: "作業中" }) })]);
  const remove = async (...ids: string[]) => {
    await t.api("POST /api/storage/remove", { body: { how: "purge", targets: targets(...ids), options: [] } });
    await until(async () => (await t.api("GET /api/storage")).body.removal === null);
    return (await t.api("POST /api/storage/notice/announce")).body.text;
  };
  assert.deepEqual([await remove("a", "b"), await remove("a")], ["2 件中 1 件を消しました", null]);
});

test("件数が多くても、進みを 1 件ごとに書かない", async () => {
  const ids = Array.from({ length: 1000 }, (_, i) => `x${i}`);
  const all = new Map(ids.map((id) => [id, { kind: "purged" } as const]));
  const t = open([
    removable(Object.fromEntries(ids.map((id) => [id, async () => ({ kind: "purged" })])), {
      remove: undefined,
      removeMany: async (_, { onDone }) => {
        for (const [id, outcome] of all) onDone(id, outcome);
        return all;
      },
    }),
  ]);
  t.k.db.exec("CREATE TEMP TABLE writes (n INTEGER); CREATE TEMP TRIGGER counted AFTER UPDATE ON storage_job BEGIN INSERT INTO writes VALUES (1); END");
  await t.api("POST /api/storage/remove", { body: { how: "purge", targets: targets(...ids), options: [] } });
  await until(async () => (await t.api("GET /api/storage")).body.removal === null);
  assert.deepEqual(removedText(t.events), ["1000 件中 1000 件を消しました"]);
  assert.ok(Number(t.k.db.prepare("SELECT count(*) AS n FROM writes").get()?.n) < 10);
});

test("起動してすぐ消し始めても、前の残りを調べ終えてから消し、両方を知らせる", async () => {
  const survey = Promise.withResolvers<void>();
  const order: string[] = [];
  const items = removable({ a: async () => (order.push("消す"), { kind: "kept", reason: "作業中" }) });
  const t = open([{ ...items, list: async () => (await survey.promise, order.push("調べる"), items.list!({})), holdCleanup: () => async () => void order.push("片付け") }]);
  const store = createStorageStore(t.k.db);
  store.saveJob({ kind: "chats", how: "purge", options: [], cleanups: ["test.items"], targets: [{ ...targets("a")[0], state: "waiting", trash_id: null, outcome: null }] });
  t.startFeature("storage");
  await t.api("POST /api/storage/remove", { body: { how: "purge", targets: targets("a"), options: [] } });
  survey.resolve();
  await until(async () => (await t.api("GET /api/storage")).body.removal === null);
  assert.deepEqual(order, ["調べる", "片付け", "消す", "片付け"]);
  assert.deepEqual((await t.api("GET /api/storage")).body.notice, { text: "前に選んだ 1 件のうち、1 件がそのまま残っています。消せませんでした", details: [{ label: "名前 a", reason: "作業中" }] });
});

test("項目の足りない古い形の進みがあっても、残りを調べて片付けを戻す", async () => {
  const t = open([removable({ a: async () => ({ kind: "gone" }) })]);
  const store = createStorageStore(t.k.db);
  store.saveJob(JSON.parse(JSON.stringify({ kind: "chats", how: "purge", options: [], targets: [{ ...targets("a")[0], state: "waiting" }] })));
  t.startFeature("storage");
  await until(() => store.notice() !== null);
  assert.equal(store.notice()?.text, "前に選んだ 1 件のうち、1 件がそのまま残っています");
});

test("測った時刻は種類ごとに出し、一部を測り直している間に開いたら、ほかの種類も測る", async () => {
  const hold = { a: Promise.withResolvers<void>(), b: Promise.withResolvers<void>() };
  const count = { a: 0, b: 0 };
  const counting = (id: "a" | "b") => ({ measure: async () => (count[id]++, await hold[id].promise, emptyMeasured()) });
  const t = open([source("test.a", "uploads", { cost: MEASURE_COST.quick, ...counting("a") }), source("test.b", "notes", counting("b"))]);
  await t.api("POST /api/storage/measure", { body: { kinds: ["uploads"] } });
  await until(() => count.a === 1);
  await t.api("POST /api/storage/open");
  hold.a.resolve();
  await until(() => count.b === 1);
  const during = (await t.api("GET /api/storage")).body;
  assert.ok(kindOf(during, "uploads")?.measured_at);
  assert.deepEqual([kindOf(during, "notes")?.measured_at, during.measured_at], [null, null]);
  // 全部を測っている間にもう一度開いても、済んだものを測り直さない
  await t.api("POST /api/storage/open");
  hold.b.resolve();
  await measured(t);
  assert.deepEqual(count, { a: 1, b: 1 });
});
