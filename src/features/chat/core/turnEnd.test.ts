// 作業の終わりに行う予約の入れ物（turnEnd.ts）: 順番・行う時・待つ予約のやり直し
import assert from "node:assert/strict";
import { test } from "vitest";
import { ScenarioProvider } from "@/features/chat/core/run/testing/scenarioProvider";
import { setupCore, until } from "@/app/core/testing/testCore";
import { LINGERING_SETTLE_MS } from "@/foundation/core/feature";
import { manualClock } from "@/foundation/core/testing/manualClock";

const at = (ms: number) => new Date(ms).toISOString();

test("作業の終わりの予約: 送信待ちを先に止め、order の順に行う（最後まで終わった作業の移動は、先に済んだ片付けを知って行う）", async () => {
  const { runner, provider, project } = setupCore(new ScenarioProvider());
  const chat = await runner.start({ projectId: project.id, prompt: "1" });
  await until(() => provider.runs.length === 1);
  const ran: string[] = [];
  runner.reserveAtTurnEnd(chat.id, { kind: "archive_chat", order: 30, label: "a", when: "any", pauseQueue: true, run: async () => (ran.push("archive"), "done") });
  runner.reserveAtTurnEnd(chat.id, { kind: "move_workplace", order: 20, label: "m", when: "completed", pauseQueue: false, run: async ({ done }) => (ran.push(`move:${done.join()}`), "done") });
  runner.reserveAtTurnEnd(chat.id, { kind: "finish_worktree", order: 10, label: "f", when: "any", pauseQueue: true, folder: "/w", run: async () => (ran.push("finish"), "done") });
  assert.deepEqual([...runner.reservedFolders()], ["/w"]);
  await runner.message(chat.id, { text: "次", when: "later" });
  provider.end(provider.runs[0], "completed", { session: "s1", at });
  await until(() => ran.length === 3 && !runner.isBusy(chat.id));
  assert.deepEqual(ran, ["finish", "move:finish_worktree", "archive"]);
  // 送信待ちは止めたまま（予約したチャットで次の指示が勝手に動かない）
  assert.equal(runner.queueState(chat.id).paused, true);
  assert.equal(provider.runs.length, 1);
  assert.equal(runner.hasTurnEnd(chat.id), false);
});

test("作業の終わりの予約: 止めた作業では最後まで終わった作業の予約を行わずにお知らせし、ほかは行う。待つ予約は、ほかのチャットが作業していないに戻ったらもう一度", async () => {
  const { store, runner, provider, project } = setupCore(new ScenarioProvider());
  const chat = await runner.start({ projectId: project.id, prompt: "1" });
  await until(() => provider.runs.length === 1);
  let tries = 0;
  runner.reserveAtTurnEnd(chat.id, { kind: "move_workplace", order: 20, label: "m", when: "completed", pauseQueue: false, run: async () => "done", skipped: () => "移しませんでした" });
  runner.reserveAtTurnEnd(chat.id, { kind: "delete_chat", order: 30, label: "d", when: "any", pauseQueue: false, run: async () => (++tries === 1 ? "wait" : "done") });
  provider.end(provider.runs[0], "cancelled", { session: "s1", at });
  await until(() => tries === 1 && !runner.isBusy(chat.id));
  assert.ok(store.events.list(chat.id).some((e) => e.type === "notice" && e.data.message === "移しませんでした"));
  assert.equal(runner.hasTurnEnd(chat.id, "delete_chat"), true);
  // ほかのチャットの作業が終わったら、待っていた予約をもう一度試す
  const other = await runner.start({ projectId: project.id, prompt: "2" });
  await until(() => provider.runs.length === 2);
  provider.end(provider.runs[1], "completed", { session: "s2", at });
  await until(() => tries === 2 && !runner.isBusy(other.id));
  assert.equal(runner.hasTurnEnd(chat.id), false);
});

test("作業の終わりの予約: 行っている間に予約し直したら、前の予約には current で伝わり、続けて新しいほうを行う（前のほうが待つと答えても）", async () => {
  const { runner, provider, project } = setupCore(new ScenarioProvider());
  const chat = await runner.start({ projectId: project.id, prompt: "1" });
  await until(() => provider.runs.length === 1);
  provider.end(provider.runs[0], "completed", { session: "s1", at });
  await until(() => !runner.isBusy(chat.id));
  const ran: string[] = [];
  const task = { kind: "finish_worktree", order: 10, label: "f", when: "any", pauseQueue: false } as const;
  const asked = Promise.withResolvers<void>();
  runner.reserveAtTurnEnd(chat.id, {
    ...task,
    run: async ({ current }) => {
      ran.push(`前 ${current()}`);
      await asked.promise;
      ran.push(`前 ${current()}`);
      return "wait";
    },
  });
  await until(() => ran.length === 1);
  runner.reserveAtTurnEnd(chat.id, { ...task, run: async ({ done }) => (ran.push(`後 ${done.join()}`), "done") });
  asked.resolve();
  await until(() => ran.length === 3);
  assert.deepEqual(ran, ["前 true", "前 false", "後 "]);
  assert.equal(runner.hasTurnEnd(chat.id), false);
});

test("作業の終わりの予約: 待つ予約どうしは呼び合わない。1 つでも済んだら、ほかの待つ予約を試し直す", async () => {
  const { runner, provider, project } = setupCore(new ScenarioProvider());
  const start = async (n: number) => {
    const chat = await runner.start({ projectId: project.id, prompt: `${n}` });
    await until(() => provider.runs.length === n);
    return chat.id;
  };
  const [moving, idle] = [await start(1), await start(2)];
  const tries = { moving: 0, idle: 0 };
  // 呼び合うと待ちを挟まずに続き、テストごと固まるので、この回数で打ち切る
  const SPINNING = 50;
  let ready = false;
  const task = { label: "x", pauseQueue: false } as const;
  runner.reserveAtTurnEnd(moving, { ...task, kind: "move_workplace", order: 20, when: "completed", run: async () => (tries.moving++, ready ? "done" : "wait") });
  runner.reserveAtTurnEnd(idle, { ...task, kind: "archive_chat", order: 30, when: "any", run: async () => (++tries.idle > SPINNING ? "done" : "wait") });
  for (const [i, run] of provider.runs.entries()) provider.end(run, "completed", { session: `s${i}`, at });
  await until(() => tries.moving > 0 && tries.idle > 0);
  for (let i = 0; i < 50; i++) await new Promise((done) => setImmediate(done));
  assert.ok(tries.idle < 10 && tries.moving < 10, JSON.stringify(tries));
  ready = true;
  runner.reserveAtTurnEnd(idle, { ...task, kind: "finish_worktree", order: 10, when: "any", run: async () => "done" });
  await until(() => !runner.isBusy(moving));
  assert.equal(runner.hasTurnEnd(moving), false);
});

test("作業の終わりの予約: 終了に入ったら、待っている予約も新しい予約も始めない。行っている途中のものには、取り消されたと伝わる", async () => {
  const { runner, provider, project } = setupCore(new ScenarioProvider());
  const chat = await runner.start({ projectId: project.id, prompt: "1" });
  await until(() => provider.runs.length === 1);
  provider.end(provider.runs[0], "completed", { session: "s1", at });
  await until(() => !runner.isBusy(chat.id));
  const ran: string[] = [];
  const asked = Promise.withResolvers<void>();
  const task = { label: "x", when: "any", pauseQueue: false } as const;
  runner.reserveAtTurnEnd(chat.id, { ...task, kind: "finish_worktree", order: 10, run: async ({ current }) => (ran.push("始めた"), await asked.promise, ran.push(`続ける ${current()}`), "done") });
  runner.reserveAtTurnEnd(chat.id, { ...task, kind: "archive_chat", order: 30, run: async () => (ran.push("次"), "done") });
  await until(() => ran.length === 1);
  assert.equal(runner.turnEndWork.count(), 1);
  const settled = runner.turnEndWork.settle();
  asked.resolve();
  await settled;
  runner.retryTurnEnds();
  for (let i = 0; i < 50; i++) await new Promise((done) => setImmediate(done));
  assert.deepEqual(ran, ["始めた", "続ける false"]);
});

test("作業の終わりの予約: 移している途中で終了に入ったら、移し終えた作業は終え（送信待ちは送らずに残す）、移さなかった作業は作業中のまま残す", async () => {
  for (const moved of [true, false]) {
    const { store, runner, provider, project } = setupCore(new ScenarioProvider());
    const chat = await runner.start({ projectId: project.id, prompt: "1" });
    await until(() => provider.runs.length === 1);
    let started = false;
    const copied = Promise.withResolvers<void>();
    // 戻せないことをする前に current を見る移動と、もう見たあとの移動
    runner.reserveAtTurnEnd(chat.id, { kind: "move_workplace", order: 20, label: "m", when: "completed", pauseQueue: false, run: async ({ current }) => ((started = true), await copied.promise, moved || current(), "done") });
    await runner.message(chat.id, { text: "次", when: "later" });
    provider.end(provider.runs[0], "completed", { session: "s1", at });
    await until(() => started);
    let waited = false;
    const settled = runner.turnEndWork.settle().then(() => (waited = true));
    for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done));
    assert.equal(waited, false);
    copied.resolve();
    await settled;
    assert.deepEqual([runner.isBusy(chat.id), runner.hasTurnEnd(chat.id), runner.turnEndWork.count()], [!moved, !moved, 0]);
    assert.deepEqual([provider.runs.length, runner.queueState(chat.id).messages.map((m) => m.text)], [1, ["次"]]);
    // 移し終えたチャットには、次に起動したときの再開の確かめを付けない
    runner.shutdown();
    assert.deepEqual(store.chats.recoverInterrupted("止まった"), moved ? [] : [chat.id]);
  }
});

test("作業の終わりの予約: 終わるときは、行っている途中のものを上限まで待つ", async () => {
  const clock = manualClock();
  const { runner, provider, project } = setupCore(new ScenarioProvider(), { clock });
  const chat = await runner.start({ projectId: project.id, prompt: "1" });
  await until(() => provider.runs.length === 1);
  runner.reserveAtTurnEnd(chat.id, { kind: "move_workplace", order: 20, label: "m", when: "completed", pauseQueue: false, run: () => new Promise(() => {}) });
  provider.end(provider.runs[0], "completed", { session: "s1", at });
  await until(() => runner.turnEndWork.count() === 1);
  const settled = runner.turnEndWork.settle();
  await clock.advance(LINGERING_SETTLE_MS);
  await settled;
  assert.equal(runner.turnEndWork.count(), 1);
});

test("作業の終わりの予約: 戻せないことを始めたら取り消しを断る。その前の取り消しは受けて、始めないように伝える", async () => {
  for (const late of [true, false]) {
    const { runner, provider, project } = setupCore(new ScenarioProvider());
    const chat = await runner.start({ projectId: project.id, prompt: "1" });
    await until(() => provider.runs.length === 1);
    const [prepared, copied] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const answers: boolean[] = [];
    let started = false;
    runner.reserveAtTurnEnd(chat.id, { kind: "move_workplace", order: 20, label: "m", when: "completed", pauseQueue: false, run: async ({ commit }) => ((started = true), await prepared.promise, answers.push(commit()), await copied.promise, "done") });
    provider.end(provider.runs[0], "completed", { session: "s1", at });
    await until(() => started);
    if (!late) runner.cancelWorkplaceMove(chat.id);
    prepared.resolve();
    await until(() => answers.length === 1);
    if (late) assert.throws(() => runner.cancelWorkplaceMove(chat.id), /もう始めているので、取り消せません/);
    copied.resolve();
    await until(() => !runner.isBusy(chat.id));
    assert.deepEqual([answers, runner.hasTurnEnd(chat.id)], [[late], false]);
  }
});

test("作業の終わりの予約: 戻せないことを始めると答えたあとで待つことになったら、また取り消せる。取り消したら、ほかのチャットを待たずに作業を終える", async () => {
  const { runner, provider, project } = setupCore(new ScenarioProvider());
  const chat = await runner.start({ projectId: project.id, prompt: "1" });
  await until(() => provider.runs.length === 1);
  let tried = 0;
  runner.reserveAtTurnEnd(chat.id, { kind: "move_workplace", order: 20, label: "m", when: "completed", pauseQueue: false, run: async ({ commit }) => (commit(), tried++, "wait") });
  provider.end(provider.runs[0], "completed", { session: "s1", at });
  await until(() => tried === 1 && runner.turnEndWork.count() === 0);
  runner.cancelWorkplaceMove(chat.id);
  await until(() => !runner.isBusy(chat.id));
  assert.equal(runner.hasTurnEnd(chat.id), false);
});

test("作業の終わりの予約: 片付けが待つ間に移動を取り消したら、片付けを残したまま作業を終える。終了に入ったあとの取り消しでも終える", async () => {
  for (const closing of [false, true]) {
    const { store, runner, provider, project } = setupCore(new ScenarioProvider());
    const chat = await runner.start({ projectId: project.id, prompt: "1" });
    await until(() => provider.runs.length === 1);
    const asked = Promise.withResolvers<void>();
    let tried = 0;
    runner.reserveAtTurnEnd(chat.id, { kind: "finish_worktree", order: 10, label: "f", when: "any", pauseQueue: false, run: async () => (++tried === 1 && (await asked.promise), "wait") });
    runner.reserveAtTurnEnd(chat.id, { kind: "move_workplace", order: 20, label: "m", when: "completed", pauseQueue: false, run: async () => "done" });
    provider.end(provider.runs[0], "completed", { session: "s1", at });
    await until(() => tried === 1);
    const settled = closing ? runner.turnEndWork.settle() : null;
    runner.cancelWorkplaceMove(chat.id);
    asked.resolve();
    await settled;
    await until(() => !runner.isBusy(chat.id));
    for (let i = 0; i < 50; i++) await new Promise((done) => setImmediate(done));
    assert.deepEqual([runner.hasTurnEnd(chat.id, "finish_worktree"), tried <= 3], [true, true]);
    runner.shutdown();
    assert.deepEqual(store.chats.recoverInterrupted("止まった"), []);
  }
});

test("作業の終わりの予約: 待っているだけの移動を、終了に入ったあとで取り消しても、作業を終える（送信待ちは送らない）", async () => {
  const { runner, provider, project } = setupCore(new ScenarioProvider());
  const chat = await runner.start({ projectId: project.id, prompt: "1" });
  await until(() => provider.runs.length === 1);
  let tried = 0;
  runner.reserveAtTurnEnd(chat.id, { kind: "move_workplace", order: 20, label: "m", when: "completed", pauseQueue: false, run: async () => (tried++, "wait") });
  await runner.message(chat.id, { text: "次", when: "later" });
  provider.end(provider.runs[0], "completed", { session: "s1", at });
  await until(() => tried === 1 && runner.turnEndWork.count() === 0);
  await runner.turnEndWork.settle();
  runner.cancelWorkplaceMove(chat.id);
  await until(() => !runner.isBusy(chat.id));
  assert.deepEqual([provider.runs.length, runner.queueState(chat.id).messages.map((m) => m.text)], [1, ["次"]]);
});

test("作業の終わりの予約: 待っている移動を置き換えたら、作業を終えずに新しいほうを行い、そのあとで送信待ちを送る。戻せないところまで進めたものは置き換えない", async () => {
  const { runner, provider, project } = setupCore(new ScenarioProvider());
  const chat = await runner.start({ projectId: project.id, prompt: "1" });
  await until(() => provider.runs.length === 1);
  const task = { kind: "move_workplace", order: 20, label: "m", when: "completed", pauseQueue: false } as const;
  const ran: string[] = [];
  const copied = Promise.withResolvers<void>();
  assert.equal(runner.reserveAtTurnEnd(chat.id, { ...task, run: async () => (ran.push("前"), "wait") }), false);
  await runner.message(chat.id, { text: "次", when: "later" });
  provider.end(provider.runs[0], "completed", { session: "s1", at });
  await until(() => ran.length === 1 && runner.turnEndWork.count() === 0);
  assert.equal(runner.reserveAtTurnEnd(chat.id, { ...task, run: async ({ commit }) => (ran.push(`後 ${commit()}・送信 ${provider.runs.length}`), await copied.promise, "done") }), true);
  await until(() => ran.length === 2);
  assert.throws(() => runner.reserveAtTurnEnd(chat.id, { ...task, run: async () => "done" }), /置き換えられません/);
  copied.resolve();
  await until(() => provider.runs.length === 2);
  assert.deepEqual([ran, runner.hasTurnEnd(chat.id)], [["前", "後 true・送信 1"], false]);
});

test("作業の終わりの予約: 作業していない間に始めた片付けの途中で次の作業が終わり、終了に入ってから移動を取り消しても、作業を終える", async () => {
  const { store, runner, provider, project } = setupCore(new ScenarioProvider());
  const chat = await runner.start({ projectId: project.id, prompt: "1" });
  await until(() => provider.runs.length === 1);
  provider.end(provider.runs[0], "completed", { session: "s1", at });
  await until(() => !runner.isBusy(chat.id));
  const asked = Promise.withResolvers<void>();
  let tried = 0;
  runner.reserveAtTurnEnd(chat.id, { kind: "finish_worktree", order: 10, label: "f", when: "any", pauseQueue: false, run: async () => (++tried === 1 && (await asked.promise), "wait") });
  await until(() => tried === 1);
  await runner.message(chat.id, { text: "2" });
  await until(() => provider.runs.length === 2);
  runner.reserveAtTurnEnd(chat.id, { kind: "move_workplace", order: 20, label: "m", when: "completed", pauseQueue: false, run: async () => "done" });
  provider.end(provider.runs[1], "completed", { session: "s1", at });
  await until(() => runner.live(chat.id).phase === "settling");
  const settled = runner.turnEndWork.settle();
  runner.cancelWorkplaceMove(chat.id);
  asked.resolve();
  await settled;
  assert.equal(runner.isBusy(chat.id), false);
  runner.shutdown();
  assert.deepEqual(store.chats.recoverInterrupted("止まった"), []);
});
