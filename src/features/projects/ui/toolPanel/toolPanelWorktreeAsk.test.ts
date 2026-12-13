import assert from "node:assert/strict";
import { test } from "vitest";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { createWindowBus } from "@/foundation/ui/navigation/windowBus";
import { createWorktreeAsks } from "./toolPanelWorktreeAsk";

type Message = { type: string; payload: unknown };

/** 送ったものを並べ、ほかのウィンドウから届いたことにできる偽の通り道（channel） */
function fakeChannel() {
  const sent: Message[] = [];
  let listener: ((e: MessageEvent<Message>) => void) | undefined;
  return {
    sent,
    deliver: (type: string, payload: unknown) => listener?.({ data: { type, payload } } as MessageEvent<Message>),
    postMessage: (message: unknown) => void sent.push(message as Message),
    addEventListener: (_type: "message", l: typeof listener) => void (listener = l),
  };
}

/** 偽の通り道と時計で作った聞き方（聞いた回の印は a1, a2, …） */
function setup() {
  const channel = fakeChannel();
  const clock = createFakeScheduler();
  let n = 0;
  const asks = createWorktreeAsks(createWindowBus(channel), clock, () => `a${++n}`);
  const answerOf = (projectId: number) => asks.answers.get().get(projectId);
  return { channel, clock, asks, answerOf };
}

test("createWorktreeAsks: ⌘K の節がいくつ使っても聞くのは 1 回で、届いた答えをみなに配る（あとから使い始めた節にも）", () => {
  const { channel, asks, answerOf } = setup();
  const releases = Array.from({ length: 9 }, () => asks.use(7));
  assert.deepEqual(channel.sent, [{ type: "toolPanelWorktreeAsk", payload: { projectId: 7, asker: "a1" } }]);
  assert.equal(answerOf(7), undefined);
  // ほかの回への答えは取らない
  channel.deliver("toolPanelWorktreeIs", { projectId: 7, asker: "other", worktree: "/elsewhere" });
  assert.equal(answerOf(7), undefined);
  channel.deliver("toolPanelWorktreeIs", { projectId: 7, asker: "a1", worktree: "/wt" });
  assert.equal(answerOf(7), "/wt");
  // 2 つ目の答え（ほかのツールパネルのウィンドウ）は最初の答えを替えない
  channel.deliver("toolPanelWorktreeIs", { projectId: 7, asker: "a1", worktree: null });
  assert.equal(answerOf(7), "/wt");
  releases.push(asks.use(7));
  assert.equal(channel.sent.length, 1);
  for (const release of releases) release();
});

test("createWorktreeAsks: 最後の 1 つがやめたら答えを捨て、次に使い始めたら聞き直す（やめるのを 2 回呼んでも 1 つと数える）", () => {
  const { channel, asks, answerOf } = setup();
  const first = asks.use(7);
  const second = asks.use(7);
  channel.deliver("toolPanelWorktreeIs", { projectId: 7, asker: "a1", worktree: "/wt" });
  first();
  first();
  assert.equal(answerOf(7), "/wt");
  second();
  assert.equal(answerOf(7), undefined);
  // やめたあとに届いた答えは使わない
  channel.deliver("toolPanelWorktreeIs", { projectId: 7, asker: "a1", worktree: "/wt" });
  assert.equal(answerOf(7), undefined);
  const again = asks.use(7);
  assert.deepEqual(channel.sent.at(-1), { type: "toolPanelWorktreeAsk", payload: { projectId: 7, asker: "a2" } });
  channel.deliver("toolPanelWorktreeIs", { projectId: 7, asker: "a2", worktree: null });
  assert.equal(answerOf(7), null);
  again();
});

test("createWorktreeAsks: 1 秒答えがなければ本体（null）にし、そのあとの答えでは替えない。プロジェクトごとに別に聞く", () => {
  const { channel, clock, asks, answerOf } = setup();
  const releaseA = asks.use(7);
  const releaseB = asks.use(8);
  assert.equal(channel.sent.length, 2);
  clock.advance(999);
  assert.equal(answerOf(7), undefined);
  channel.deliver("toolPanelWorktreeIs", { projectId: 8, asker: "a2", worktree: "/b" });
  clock.advance(1);
  assert.equal(answerOf(7), null);
  assert.equal(answerOf(8), "/b");
  channel.deliver("toolPanelWorktreeIs", { projectId: 7, asker: "a1", worktree: "/late" });
  assert.equal(answerOf(7), null);
  releaseA();
  releaseB();
  // やめたら待っている時計も残さない
  assert.equal(clock.pending.timers, 0);
});
