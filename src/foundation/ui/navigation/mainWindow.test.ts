import assert from "node:assert/strict";
import { test, vi } from "vitest";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { fakeWindows } from "@/foundation/ui/testing/fakeWindows";
import { createMainWindow, MAIN_KEEP_MS } from "./mainWindow";
import type { WindowBus } from "./windowBus";

declare module "./windowBus" {
  interface WindowMessageMap {
    /** テストだけの頼み */
    sampleAsk: { n: number };
  }
}

/** メインのウィンドウを前に出した・閉じていれば開いた回数を数える */
function stubWindows() {
  const focusMain = vi.fn(async () => {});
  const openMain = vi.fn(async () => {});
  vi.stubGlobal("window", { kickoff: { windows: { focusMain, openMain } } });
  return { calls: () => [focusMain.mock.calls.length, openMain.mock.calls.length] };
}

/** そのウィンドウに届いたもの（重ねて開いているものを閉じる頼みと、テストの頼み）を順に並べる */
function logOf(bus: WindowBus): string[] {
  const got: string[] = [];
  bus.on("revealPage", () => got.push("閉じる"));
  bus.on("sampleAsk", ({ n }) => got.push(`頼み${n}`));
  return got;
}

test("ask: メインのウィンドウが受けていればその場で届き、受け取られたと返る。画面を替える頼みは、重ねて開いているものを先に閉じて前に出す", async () => {
  const { calls } = stubWindows();
  const windows = fakeWindows();
  const main = windows.join();
  const got = logOf(main);
  createMainWindow(main).receive();
  const popout = createMainWindow(windows.join());
  assert.equal(await popout.ask("sampleAsk", { n: 1 }), true);
  assert.deepEqual([got, calls()], [["閉じる", "頼み1"], [1, 0]]);
  // 上に重ねて開く頼みは閉じずに前に出し、見せるウィンドウを受け手が決める頼みは、閉じているときに開くだけ
  await popout.ask("sampleAsk", { n: 2 }, { show: "over" });
  await popout.ask("sampleAsk", { n: 3 }, { show: "receiver" });
  assert.deepEqual([got.slice(2), calls()], [["頼み2", "頼み3"], [2, 1]]);
});

test("ask: メインのウィンドウが閉じていても、開いて受けられるようになったら頼んだ順に 1 回ずつ届く。ほかの別ウィンドウには届かない", async () => {
  stubWindows();
  const windows = fakeWindows();
  const popout = createMainWindow(windows.join());
  const other = logOf(windows.join());
  const first = popout.ask("sampleAsk", { n: 1 });
  void popout.ask("sampleAsk", { n: 2 }, { show: "over" });
  // 受け手を付けただけ（チャットの一覧などを読んでいる途中）では届かない
  const bus = windows.join();
  const got = logOf(bus);
  assert.deepEqual(got, []);
  const main = createMainWindow(bus);
  const stop = main.receive();
  assert.deepEqual(got, ["閉じる", "頼み1", "頼み2"]);
  assert.deepEqual(await Promise.all([first, popout.lastTaken()]), [true, true]);
  // 受け直しても、受け取ったものは届かない
  stop();
  main.receive();
  assert.equal(got.length, 3);
  assert.deepEqual(other, []);
});

test("ask: 持っておく上限を過ぎた頼みは、あとでメインのウィンドウを開いても届けず、受け取られなかったと返す", async () => {
  stubWindows();
  const windows = fakeWindows();
  const clock = createFakeScheduler();
  const popout = createMainWindow(windows.join(), clock);
  const old = popout.ask("sampleAsk", { n: 1 });
  clock.advance(MAIN_KEEP_MS);
  void popout.ask("sampleAsk", { n: 2 });
  clock.advance(1);
  const main = windows.join();
  const got = logOf(main);
  createMainWindow(main).receive();
  assert.deepEqual(got, ["閉じる", "頼み2"]);
  assert.deepEqual([await old, await popout.lastTaken()], [false, true]);
});

test("lastTaken: 何も頼んでいなければ、待たせない", async () => {
  assert.equal(await createMainWindow(fakeWindows().join()).lastTaken(), true);
});

test("ask: 中身を作る関数を渡すと、送るたびに作り直す（閉じていたメインのウィンドウを開いている間に変わったものも届く）", async () => {
  stubWindows();
  const windows = fakeWindows();
  const popout = createMainWindow(windows.join());
  let n = 1;
  const taken = popout.ask("sampleAsk", () => ({ n }));
  n = 2;
  const bus = windows.join();
  const got = logOf(bus);
  createMainWindow(bus).receive();
  assert.deepEqual(got, ["閉じる", "頼み2"]);
  assert.equal(await taken, true);
});
