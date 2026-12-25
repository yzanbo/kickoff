// コアの見張り役: 落ちたら残った子を止めてから作り直し、5 分に 3 回落ちたら止める（Electron の utilityProcess は偽の子）
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { onTestFinished, test, vi } from "vitest";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { settle } from "@shared/foundation/testing/async";
import type { CoreState } from "@shared/foundation/ipc";
import type { RestoreChoice } from "@/foundation/core/db/restore";
import type { StartFailure } from "@/foundation/core/db/startFailure";
import type { FailureAnswer } from "./coreChild";

/** 偽のコアのプロセス（init を受けたら ready を返す。exit で落ちたことにする） */
class FakeChild extends EventEmitter {
  /** close を頼まれたら終わるか（false なら、頼まれても終わらない詰まったコア） */
  exitOnClose = true;
  /** 起動に失敗するコアか（failed を返して終わる） */
  static failing = false;
  /** 開いた DB の印 */
  static mark: string | null = null;
  /** 失敗に付ける原因 */
  static failure: StartFailure | null = null;
  constructor(readonly pid: number) {
    super();
  }
  postMessage(message: { t?: string; id?: number; method?: string }) {
    if (message.t === "init" && FakeChild.failing) {
      queueMicrotask(() => {
        this.emit("message", { t: "failed", message: "DB を開けません", failure: FakeChild.failure });
        queueMicrotask(() => this.emit("exit", 1));
      });
    } else if (message.t === "init") queueMicrotask(() => this.emit("message", { t: "ready", ready: { databaseMark: FakeChild.mark, pid: this.pid, token: "t", localUrl: "http://127.0.0.1:1", timings: {} } }));
    // 本物のコアと同じく、答えを返してから終わる
    if (message.t === "call" && message.method === "close" && this.exitOnClose) {
      queueMicrotask(() => {
        this.emit("message", { t: "result", id: message.id, ok: true, value: undefined });
        this.emit("exit", 0);
      });
    }
  }
  kill() {
    this.emit("exit", 0);
  }
}
/** 選べるもののない失敗だけを起こすテスト */
const NEVER_ASKED = { ask: async () => "unavailable" as const, onReplaced: () => {} };
const forked: FakeChild[] = [];
vi.mock("electron", () => ({ // test-rules-ignore: electron は Node のテストで読めない（子プロセスの作り方を偽物にする）
  utilityProcess: { fork: () => (forked.push(new FakeChild(1000 + forked.length)), forked.at(-1)) },
  MessageChannelMain: class {},
}));

test("CoreProcess: 落ちたら残った子を（親を確かめてから）止めて作り直し、続けて落ちたら failed で止める", async () => {
  const clock = manualClock();
  const { CoreProcess } = await import("./coreProcess");
  const states: CoreState[] = [];
  const killed: number[] = [];
  const core = new CoreProcess({
    file: "core.js",
    args: [],
    dbWorkerFile: "dbWorker.js",
    init: () => ({}) as never,
    handlers: {} as never,
    ...NEVER_ASKED,
    onState: (s) => states.push(s),
    log: () => {},
    clock,
    // 覚えた子 77 は落ちたコアの子としてプロセスの表にある。止めたら終わる
    host: { processTable: async () => new Map([[77, { pid: 77, ppid: 1000, elapsed: null, command: "claude" }]]), alive: (pid) => !killed.includes(pid) },
  });
  vi.spyOn(process, "kill").mockImplementation((pid) => void killed.push(Number(pid)) as never);
  await core.start();
  assert.equal(core.state, "ready");
  forked[0].emit("message", { t: "event", name: "children", payload: { state: "started", pid: 77, group: false } });
  // 落ちる → 子を止める → 0.5 秒待って作り直す
  forked[0].emit("exit", 1);
  await settle();
  await clock.advance(600);
  await settle();
  assert.deepEqual(killed, [77]);
  assert.equal(forked.length, 2);
  assert.equal(core.state, "ready");
  // 5 分のうちに続けて 2 回落ちたら、3 回目で作り直さない
  forked[1].emit("exit", 1);
  await settle();
  await clock.advance(2_100);
  await settle();
  forked[2].emit("exit", 1);
  await settle();
  await clock.advance(10_000);
  await settle();
  assert.equal(forked.length, 3);
  assert.deepEqual(states, ["ready", "restarting", "ready", "restarting", "ready", "failed"]);
  await core.close(10);
});

test("CoreProcess.close: 待つ上限までに終われば exited、終わらなければ SIGTERM を送って terminated", async () => {
  const { CoreProcess } = await import("./coreProcess");
  const make = (clock: ReturnType<typeof manualClock>) =>
    new CoreProcess({
      file: "core.js",
      args: [],
      dbWorkerFile: "dbWorker.js",
      init: () => ({}) as never,
      handlers: {} as never,
    ...NEVER_ASKED,
      onState: () => {},
      log: () => {},
      clock,
      host: { processTable: async () => new Map(), alive: () => false },
    });
  const answering = make(manualClock());
  await answering.start();
  assert.equal(await answering.close(1000), "exited");

  const clock = manualClock();
  const stuck = make(clock);
  await stuck.start();
  const child = forked.at(-1)!;
  child.exitOnClose = false;
  const killed = vi.spyOn(child, "kill");
  const closing = stuck.close(1000);
  await settle();
  await clock.advance(1000);
  await settle();
  // close の答えを待ち切ったあと、残りの時間（0）で exit を待つ分
  await clock.advance(0);
  await settle();
  assert.equal(await closing, "terminated");
  assert.equal(killed.mock.calls.length, 1);
});

test("起動できなかった（failed のあとに終わった）コアは、落ちた扱いにして作り直さない。もう一度 start できる", async () => {
  const { CoreProcess } = await import("./coreProcess");
  const clock = manualClock();
  const states: CoreState[] = [];
  const core = new CoreProcess({
    file: "core.js",
    args: [],
    dbWorkerFile: "dbWorker.js",
    init: () => ({}) as never,
    handlers: {} as never,
    ...NEVER_ASKED,
    onState: (s) => states.push(s),
    log: () => {},
    clock,
    host: { processTable: async () => new Map(), alive: () => false },
  });
  const before = forked.length;
  FakeChild.failing = true;
  await assert.rejects(core.start(), /DB を開けません/);
  await settle();
  await clock.advance(60_000);
  await settle();
  assert.equal(forked.length, before + 1);
  assert.deepEqual(states, []);
  FakeChild.failing = false;
  await core.start();
  assert.deepEqual(states, ["ready"]);
  await core.close(10);
});

/** DB が壊れていて、choice を渡されるまで起きないコア。answers = 聞かれたときの答え（順に） */
async function brokenDb(answers: (() => FailureAnswer | Promise<FailureAnswer>)[]) {
  const { CoreProcess } = await import("./coreProcess");
  const clock = manualClock();
  /** 次に choice を渡したときの失敗: unchanged = 入れ替える前（DB は元のまま）/ swapped = 入れ替えたあと */
  let failOnce: "unchanged" | "swapped" | null = null;
  const seen = { asked: [] as boolean[], choices: [] as (RestoreChoice | null)[], states: [] as CoreState[], replaced: 0 };
  FakeChild.failure = { kind: "damaged", message: "壊れています", offer: { name: "控え", at: 0 }, backupsUnusable: false, canUndo: false };
  onTestFinished(() => void ((FakeChild.failing = false), (FakeChild.failure = null), (FakeChild.mark = null)));
  const core = new CoreProcess({
    file: "core.js",
    args: [],
    dbWorkerFile: "dbWorker.js",
    init: (_reason, choice) => {
      seen.choices.push(choice);
      if (choice && failOnce !== "unchanged") FakeChild.mark = `入れ替え ${forked.length}`;
      if (failOnce) [FakeChild.failing, failOnce] = [true, null];
      else if (choice || seen.choices.at(-2)) FakeChild.failing = false;
      return {} as never;
    },
    handlers: {} as never,
    ask: async (_failure, starting) => (seen.asked.push(starting), answers.shift()!()),
    onReplaced: () => void seen.replaced++,
    onState: (s) => seen.states.push(s),
    log: () => {},
    clock,
    host: { processTable: async () => new Map(), alive: () => false },
  });
  return { core, clock, seen, failOnce: (when: "unchanged" | "swapped") => void (failOnce = when) };
}
const RESTORE: RestoreChoice = { kind: "restore", name: "控え" };

test("起動: 選べるものがある失敗なら聞き、選んだものを 1 回だけ渡して起こし直す", async () => {
  const { core, clock, seen } = await brokenDb([() => RESTORE]);
  FakeChild.failing = true;
  await core.start();
  assert.deepEqual([seen.asked, seen.choices, seen.states, seen.replaced], [[true], [null, RESTORE], ["ready"], 0]);
  // そのあとに落ちても、同じ控えにもう一度戻さない
  forked.at(-1)!.emit("exit", 1);
  await settle();
  await clock.advance(600);
  await settle();
  assert.deepEqual(seen.choices, [null, RESTORE, null]);
  await core.close(10);
});

test("起動: ［終了］を選んだ・聞いている間に終了したら、起こし直さずに「聞いた」印を付けて投げる", async () => {
  const chosen = await brokenDb([() => "later"]);
  FakeChild.failing = true;
  await assert.rejects(chosen.core.start(), (e) => (e as { answered?: boolean }).answered === true);
  assert.equal(chosen.seen.choices.length, 1);

  let answer!: (a: FailureAnswer) => void;
  const closing = await brokenDb([() => new Promise((resolve) => (answer = resolve))]);
  FakeChild.failing = true;
  const started = assert.rejects(closing.core.start(), (e) => (e as { answered?: boolean }).answered === true);
  await settle();
  assert.equal(await closing.core.close(10), "none");
  answer(RESTORE);
  await started;
  assert.equal(closing.seen.choices.length, 1);
});

test("使っている途中: 落ちて起こせないときも 1 回目で聞き、入れ替えたら画面を読み込み直す。「あとで」なら作り直しをやめる", async () => {
  const { core, clock, seen } = await brokenDb([() => "later", () => RESTORE]);
  await core.start();
  FakeChild.failing = true;
  forked.at(-1)!.emit("exit", 1);
  await settle();
  await clock.advance(600);
  await settle();
  assert.deepEqual([seen.asked, core.state], [[false], "failed"]);
  await clock.advance(60_000);
  await settle();
  assert.equal(seen.choices.length, 2);
  // 利用者が［起動し直す］を押すと、もう一度聞く
  await core.restart();
  assert.deepEqual([seen.choices.slice(2), core.state, seen.replaced], [[null, RESTORE], "ready", 1]);
  await core.close(10);
});

test("使っている最中の入れ替え: コアに片付けさせてから起こし直す。入れ替えられなければ、元の DB で起こし直してわけを返す", async () => {
  const { core, clock, seen } = await brokenDb([]);
  await core.start();
  const before = forked.length;
  assert.equal(await core.replace(RESTORE, 1000), null);
  assert.deepEqual([forked.length - before, seen.choices, seen.states, seen.replaced], [1, [null, RESTORE], ["ready", "restarting", "ready"], 1]);

  // 控えを写せない（DB は元のまま）: 1 回目だけ失敗する
  FakeChild.failure = { kind: "other", message: "写せません", offer: null, backupsUnusable: false, canUndo: false };
  const failing = await brokenDb([() => "unavailable"]);
  await failing.core.start();
  failing.failOnce("unchanged");
  assert.equal(await failing.core.replace(RESTORE, 1000), "控えに戻せなかったので、元のまま起動し直しました。DB を開けません");
  assert.deepEqual([failing.seen.choices, failing.core.state, failing.seen.replaced], [[null, RESTORE, null], "ready", 0]);
  await failing.core.close(10);

  // 片付けが終わらなければ、待つ上限で止めてから入れ替える
  forked.at(-1)!.exitOnClose = false;
  const child = [...forked].reverse().find((c) => c.pid === 1000 + before)!;
  child.exitOnClose = false;
  const replacing = core.replace(RESTORE, 1000);
  await settle();
  await clock.advance(1000);
  await settle();
  await clock.advance(0);
  assert.equal(await replacing, null);
  assert.equal(seen.replaced, 2);
  await core.close(10);
  assert.match((await core.replace(RESTORE, 1000)) ?? "", /動いていない/);
});

test("入れ替えたあとに失敗しても、次に起こしたコアが続きから進めたら、戻せたことにして画面を読み込み直す", async () => {
  const full = await brokenDb([() => "unavailable"]);
  await full.core.start();
  full.failOnce("swapped");
  assert.equal(await full.core.replace(RESTORE, 1000), null);
  assert.deepEqual([full.seen.choices, full.core.state, full.seen.replaced], [[null, RESTORE, null], "ready", 1]);
  await full.core.close(10);

  // ［あとで］を選び、あとから［起動し直す］を押したとき
  const later = await brokenDb([() => "later"]);
  await later.core.start();
  later.failOnce("swapped");
  assert.equal(await later.core.replace(RESTORE, 1000), null);
  assert.deepEqual([later.core.state, later.seen.replaced], ["failed", 0]);
  await later.core.restart();
  assert.deepEqual([later.core.state, later.seen.replaced], ["ready", 1]);
  await later.core.close(10);
});

test("起動し直す: DB はそのままで、コアに片付けさせてから起こし直し、画面を読み込み直す。起こせなければわけを返す", async () => {
  const { core, seen } = await brokenDb([]);
  await core.start();
  assert.equal(await core.rerun(1000), null);
  assert.deepEqual([seen.choices, seen.states, seen.replaced], [[null, null], ["ready", "restarting", "ready"], 1]);
  await core.close(10);
  assert.match((await core.rerun(1000)) ?? "", /動いていない/);

  const later = await brokenDb([() => "later"]);
  await later.core.start();
  later.failOnce("unchanged");
  assert.match((await later.core.rerun(1000)) ?? "", /起動し直せませんでした/);
  assert.equal(later.seen.replaced, 0);
  await later.core.close(10);
});
