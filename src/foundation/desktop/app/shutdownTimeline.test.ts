import assert from "node:assert/strict";
import { test } from "vitest";
import { deferred } from "@shared/foundation/testing/async";
import { childAppsNote, coreCloseNote, createShutdownTimeline } from "./shutdownTimeline";

/** 呼ぶたびに進めた時刻を返す時計 */
function steppingClock() {
  let at = 1_000;
  return { now: () => at, advance: (ms: number) => void (at += ms) };
}

test("段ごとの時間を決まった順に並べ、合計は作った時刻から数える", async () => {
  const clock = steppingClock();
  const timeline = createShutdownTimeline(clock.now);
  clock.advance(5);
  await timeline.measure("core", async () => {
    clock.advance(120);
    return "exited" as const;
  }, coreCloseNote);
  await timeline.measure("running_chats", async () => {
    clock.advance(12);
    return [{ title: "a" }, { title: "b" }];
  }, (chats) => `${chats.length} 件`);
  assert.equal(timeline.summary(), "終了の片付け 合計 137ms: 作業中のチャットを聞く 12ms（2 件）・コア 120ms");
});

test("終わらなかった段は「終わらず」、打ち切りは合計に書き添える", async () => {
  const clock = steppingClock();
  const timeline = createShutdownTimeline(clock.now);
  const never = deferred<void>();
  void timeline.measure("child_apps", () => never.promise);
  clock.advance(5000);
  timeline.note("5 秒で打ち切り");
  assert.equal(timeline.summary(), "終了の片付け 合計 5000ms（5 秒で打ち切り）: 子の Electron 5000ms で終わらず");
});

test("失敗した段は「失敗」と書いて投げ直す", async () => {
  const clock = steppingClock();
  const timeline = createShutdownTimeline(clock.now);
  await assert.rejects(timeline.measure("local_files", async () => {
    clock.advance(3);
    throw new Error("書けない");
  }), /書けない/);
  assert.equal(timeline.summary(), "終了の片付け 合計 3ms: ファイルの片付け 3ms（失敗）");
});

test("段を測っていなければ合計だけ", () => {
  assert.equal(createShutdownTimeline(() => 0).summary(), "終了の片付け 合計 0ms");
});

test("子の Electron とコアの書き添え", () => {
  assert.equal(childAppsNote({ found: 0, remaining: 0 }), null);
  assert.equal(childAppsNote({ found: 2, remaining: 0 }), "2 件");
  assert.equal(childAppsNote({ found: 2, remaining: 1 }), "2 件・1 件が待つ上限までに終わらず");
  assert.equal(coreCloseNote("exited"), null);
  assert.equal(coreCloseNote("terminated"), "待つ上限までに終わらず SIGTERM");
  assert.equal(coreCloseNote("none"), "コアなし");
});
