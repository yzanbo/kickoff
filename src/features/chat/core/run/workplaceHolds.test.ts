import assert from "node:assert/strict";
import { test } from "vitest";
import { Conflict } from "@/foundation/core/errors";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { requireFree, WorkplaceHeld, WorkplaceHolds } from "./workplaceHolds";

const TREE = "/w/task-1";

function setup(working: number[] = []) {
  const clock = manualClock();
  const log: string[] = [];
  const released: number[] = [];
  const droppedIds: number[] = [];
  let freed = 0;
  const holds = new WorkplaceHolds({
    working: (id) => working.includes(id),
    released: (id, dropped) => void (released.push(id), dropped && droppedIds.push(id)),
    changed: () => {},
    freed: () => void (freed += 1),
    clock,
    log: { warn: (message: string) => void log.push(message) },
  });
  return { holds, clock, log, released, droppedIds, freed: () => freed };
}

test("重なる印は何も付けずに断り、先の印は残る（フォルダの中と外・チャット）。外せるのは自分の印だけ", () => {
  const { holds, released } = setup();
  const first = holds.hold({ roots: [TREE], chatIds: [1] });
  assert.throws(() => holds.hold({ roots: [`${TREE}/packages/a`], chatIds: [2] }), WorkplaceHeld);
  assert.throws(() => holds.hold({ roots: ["/w/other"], chatIds: [1] }), WorkplaceHeld);
  assert.deepEqual([holds.heldChat(1), holds.heldChat(2)], [true, false]);
  // 名前の頭が同じだけの別のフォルダは重ならない
  const second = holds.hold({ roots: [`${TREE}0`], chatIds: [2] });
  second.release();
  second.release();
  assert.deepEqual([holds.heldChat(1), holds.heldChat(2), released], [true, false, [2]]);
  assert.equal(holds.heldChat(1, first), false);
  first.release();
  assert.equal(holds.heldChat(1), false);
  holds.hold({ roots: [TREE], chatIds: [1] }).release();
});

test("使い始めている登録があれば片付けを断り、片付け中なら使い始めるのを断る。同じフォルダは同時に使い始めてよい", () => {
  const { holds, freed } = setup();
  const [a, b] = [holds.enter(`${TREE}/packages/a`), holds.enter(`${TREE}/packages/a`)];
  a();
  a();
  assert.throws(() => holds.hold({ roots: [TREE], chatIds: [] }), WorkplaceHeld);
  b();
  assert.equal(freed(), 2);
  const hold = holds.hold({ roots: [TREE], chatIds: [] });
  assert.throws(() => holds.enter(TREE), WorkplaceHeld);
  // 本体と、関係のないフォルダは断らない
  for (const folder of [null, undefined, "", "/w/other"]) holds.enter(folder)();
  hold.release();
  holds.enter(TREE)();
});

test("作業中のチャットがあれば断る（自分の作業の終わりに片付けるチャットは数えない）。断っても印は残らない", () => {
  const { holds } = setup([1]);
  assert.throws(
    () => holds.hold({ roots: [TREE], chatIds: [2, 1] }),
    (e) => e instanceof Conflict && !(e instanceof WorkplaceHeld),
  );
  assert.equal(holds.heldChat(2), false);
  holds.hold({ roots: [TREE], chatIds: [2, 1], settling: 1 }).release();
});

test("60 秒たっても外れなければログに書く（自動では外さない）。先に外せば書かない", async () => {
  const { holds, clock, log } = setup();
  holds.hold({ roots: ["/w/fast"], chatIds: [] }).release();
  holds.hold({ roots: [TREE], chatIds: [3] });
  await clock.advance(60_000);
  assert.equal(log.length, 1);
  assert.match(log[0], /task-1.*3/);
  assert.equal(holds.heldChat(3), true);
});

test("requireFree: 作業中の文を先に、片付け中なら共通の文で断る", () => {
  requireFree([1, 2], () => null, "作業中");
  assert.throws(() => requireFree([1, 2], (id) => (id === 1 ? "held" : "busy"), "作業中です"), /作業中です/);
  assert.throws(() => requireFree([1, 2], (id) => (id === 2 ? "held" : null), "作業中"), WorkplaceHeld);
});

test("再開を取り消したチャットは印に覚え、外すときにそのチャットだけ、留めたものも送らないように伝える", () => {
  const { holds, released, droppedIds } = setup();
  const hold = holds.hold({ roots: [TREE], chatIds: [1, 2] });
  holds.keepDropped(hold, 2);
  hold.release();
  assert.deepEqual([released, droppedIds], [[1, 2], [2]]);
});
