import assert from "node:assert/strict";
import { test } from "vitest";
import type { BusEvent } from "@shared/foundation/contract";
import { createHostQuery, type HostLink } from "./hostQuery";

// つながりの偽物
function fakeLink(kind = "open") {
  const opens = new Set<() => void>();
  const events = new Set<(e: BusEvent) => void>();
  const link = { state: { kind }, onOpen: (f: () => void) => (opens.add(f), () => void opens.delete(f)), onEvent: (f: (e: BusEvent) => void) => (events.add(f), () => void events.delete(f)) };
  return { link: link as HostLink, open: () => opens.forEach((f) => f()), emit: (n: string) => events.forEach((f) => f(n as unknown as BusEvent)), size: () => opens.size + events.size };
}
// 答える時を手で決める読み込み
function manual<T>() {
  const calls: { ok(v: T): void; ng(e: unknown): void }[] = [];
  return { calls, load: () => new Promise<T>((ok, ng) => calls.push({ ok, ng })) };
}
const tick = () => new Promise<void>((r) => setImmediate(r));
const add = (list: string[], e: BusEvent) => (list.includes(e as unknown as string) ? list : [...list, e as unknown as string]);

test("つながっていれば読み、つながり直すと読み直して、古い答えを捨てる", async () => {
  const q = createHostQuery<string[]>([]);
  const l = fakeLink();
  const m = manual<string[]>();
  const stop = q.start({ link: l.link, load: m.load, when: "open" }, () => {});
  l.open();
  assert.equal(m.calls.length, 2);
  m.calls[1].ok(["新"]);
  await tick();
  m.calls[0].ok(["古"]);
  await tick();
  assert.deepEqual(q.view(), { data: ["新"], error: null, loaded: true });
  stop();
  assert.equal(l.size(), 0);
});
test("つなぎ直しが答えより速く続いても、届いた答えから順に出す。前の失敗は、後の読み込みに任せる", async () => {
  const q = createHostQuery<string[]>([]);
  const l = fakeLink();
  const m = manual<string[]>();
  q.start({ link: l.link, load: m.load, when: "open", onEvent: add }, () => {});
  l.open();
  l.emit("a");
  l.open();
  m.calls[0].ok(["1"]);
  await tick();
  assert.deepEqual(q.view().data, ["1", "a"]);
  m.calls[1].ng("だめ");
  await tick();
  assert.equal(q.view().error, null);
  m.calls[2].ok(["3"]);
  await tick();
  assert.deepEqual(q.view().data, ["3"]);
});
test("読んでいる間の知らせと直しは、届いた答えにも同じ順で当て直す", async () => {
  const q = createHostQuery<string[]>([]);
  const l = fakeLink();
  const m = manual<string[]>();
  q.start({ link: l.link, load: m.load, when: "open", onEvent: add }, () => {});
  l.emit("a");
  q.setData((v) => [...v, "b"]);
  assert.deepEqual(q.view().data, ["a", "b"]);
  m.calls[0].ok(["x", "a"]);
  await tick();
  assert.deepEqual(q.view().data, ["x", "a", "b"]);
  l.emit("c");
  assert.deepEqual(q.view().data, ["x", "a", "b", "c"]);
});
test("失敗は値を残し、次に読めたら消える。やめたあとの答えは捨てる。now は待たずに 1 回だけ", async () => {
  const q = createHostQuery("初め");
  const l = fakeLink("closed");
  const m = manual<string>();
  const stop = q.start({ link: l.link, load: m.load, when: "now" }, () => {});
  l.open();
  assert.equal(m.calls.length, 1);
  m.calls[0].ng("だめ");
  await tick();
  assert.equal(q.view().error?.message, "だめ");
  assert.equal(q.view().data, "初め");
  stop();
  const again = q.start({ link: l.link, load: m.load, when: "now" }, () => {});
  m.calls[1].ok("次");
  await tick();
  assert.deepEqual(q.view(), { data: "次", error: null, loaded: true });
  again();
  const off = q.start({ link: l.link, load: m.load, when: "now" }, () => {});
  off();
  m.calls[2].ok("遅い");
  await tick();
  assert.equal(q.view().data, "次");
});
test("後から始めた読み込みが先に失敗しても、前の読み込みが成功したらその答えを出し、失敗を消す", async () => {
  const q = createHostQuery("初め");
  const l = fakeLink();
  const m = manual<string>();
  const stop = q.start({ link: l.link, load: m.load, when: "open" }, () => {});
  l.open();
  m.calls[1].ng("だめ");
  await tick();
  assert.deepEqual([q.view().data, q.view().error?.message], ["初め", "だめ"]);
  m.calls[0].ok("届いた");
  await tick();
  assert.deepEqual(q.view(), { data: "届いた", error: null, loaded: true });
  // やめたあとの失敗は出さない
  l.open();
  stop();
  m.calls[2].ng("遅い失敗");
  await tick();
  assert.equal(q.view().error, null);
});
