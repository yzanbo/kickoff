import assert from "node:assert/strict";
import { test } from "vitest";
import { createFakeScheduler } from "@shared/foundation/testing/fakeScheduler";
import { fakeWindows } from "@/foundation/ui/testing/fakeWindows";
import { createWorktreeAsks } from "./toolPanelWorktreeAsk";

/** 偽の通り道と時計で作った聞き方（聞いた回の印は a1, a2, …。asked は聞いた知らせ、answer はツールパネルを描くウィンドウからの答え） */
function setup() {
  const windows = fakeWindows();
  const here = windows.join();
  const toolPanel = windows.join();
  const clock = createFakeScheduler();
  let n = 0;
  const asks = createWorktreeAsks(here, clock, () => `a${++n}`);
  const answerOf = (projectId: number) => asks.answers.get().get(projectId);
  const answer = (projectId: number, asker: string, worktree: string | null) => toolPanel.post("toolPanelWorktreeIs", { projectId, asker, worktree });
  return { asked: here.sent, answer, clock, asks, answerOf };
}

test("createWorktreeAsks: ⌘K の節がいくつ使っても聞くのは 1 回で、届いた答えをみなに配る（あとから使い始めた節にも）", () => {
  const { asked, answer, asks, answerOf } = setup();
  const releases = Array.from({ length: 9 }, () => asks.use(7));
  assert.deepEqual(asked, [{ type: "toolPanelWorktreeAsk", payload: { projectId: 7, asker: "a1" } }]);
  assert.equal(answerOf(7), undefined);
  // ほかの回への答えは取らない
  answer(7, "other", "/elsewhere");
  assert.equal(answerOf(7), undefined);
  answer(7, "a1", "/wt");
  assert.equal(answerOf(7), "/wt");
  // 2 つ目の答え（ほかのツールパネルのウィンドウ）は最初の答えを替えない
  answer(7, "a1", null);
  assert.equal(answerOf(7), "/wt");
  releases.push(asks.use(7));
  assert.equal(asked.length, 1);
  for (const release of releases) release();
});

test("createWorktreeAsks: 最後の 1 つがやめたら答えを捨て、次に使い始めたら聞き直す（やめるのを 2 回呼んでも 1 つと数える）", () => {
  const { asked, answer, asks, answerOf } = setup();
  const first = asks.use(7);
  const second = asks.use(7);
  answer(7, "a1", "/wt");
  first();
  first();
  assert.equal(answerOf(7), "/wt");
  second();
  assert.equal(answerOf(7), undefined);
  // やめたあとに届いた答えは使わない
  answer(7, "a1", "/wt");
  assert.equal(answerOf(7), undefined);
  const again = asks.use(7);
  assert.deepEqual(asked.at(-1), { type: "toolPanelWorktreeAsk", payload: { projectId: 7, asker: "a2" } });
  answer(7, "a2", null);
  assert.equal(answerOf(7), null);
  again();
});

test("createWorktreeAsks: 1 秒答えがなければ本体（null）にし、そのあとの答えでは替えない。プロジェクトごとに別に聞く", () => {
  const { asked, answer, clock, asks, answerOf } = setup();
  const releaseA = asks.use(7);
  const releaseB = asks.use(8);
  assert.equal(asked.length, 2);
  clock.advance(999);
  assert.equal(answerOf(7), undefined);
  answer(8, "a2", "/b");
  clock.advance(1);
  assert.equal(answerOf(7), null);
  assert.equal(answerOf(8), "/b");
  answer(7, "a1", "/late");
  assert.equal(answerOf(7), null);
  releaseA();
  releaseB();
  // やめたら待っている時計も残さない
  assert.equal(clock.pending.timers, 0);
});
