// 起動できないときに聞く順番（確かめで戻る・終了の途中・ウィンドウのないとき）
import assert from "node:assert/strict";
import { test } from "vitest";
import type { StartFailure } from "@/foundation/core/db/startFailure";
import { askStartFailure } from "./startFailureAsk";

const at = new Date(2026, 11, 21, 9, 5).getTime();
const make = (over: Partial<StartFailure>): StartFailure => ({ kind: "damaged", message: "壊れています", offer: { name: "控え", at }, backupsUnusable: false, canUndo: false, ...over });

/** press = 押すボタンの文（順に。null は、聞いている間に終了が決まってシートが閉じた） */
function setup(press: (string | null)[], hasWindow = true) {
  let quitting = false;
  const seen = { asked: 0, quits: 0 };
  const ui = {
    ask: async ({ buttons, cancelId }: { buttons: string[]; cancelId: number }) => {
      seen.asked++;
      const label = press.shift() ?? null;
      if (label === null) {
        quitting = true;
        return cancelId;
      }
      assert.ok(buttons.includes(label), `${label} がない: ${buttons.join("・")}`);
      return buttons.indexOf(label);
    },
    hasWindow: () => hasWindow,
    isQuitting: () => quitting,
    quit: () => void seen.quits++,
  };
  return { seen, run: (failure: StartFailure, starting = true) => askStartFailure(failure, starting, ui) };
}

test("控えに戻す・使える控えがないときの新しく始めるは、1 回聞いたらそのまま行う", async () => {
  const restore = setup(["12/21 の控えに戻す"]);
  assert.deepEqual([await restore.run(make({})), restore.seen.asked], [{ kind: "restore", name: "控え" }, 1]);
  const fresh = setup(["新しく始める"]);
  assert.deepEqual([await fresh.run(make({ offer: null })), fresh.seen.asked], [{ kind: "fresh" }, 1]);
});

test("控えに戻せるのに新しく始めるときだけ確かめ、［やめる］なら初めの問いに戻る", async () => {
  const t = setup(["新しく始める", "やめる", "新しく始める", "新しく始める"]);
  assert.deepEqual([await t.run(make({ kind: "missing" })), t.seen.asked], [{ kind: "fresh" }, 4]);
});

test("聞いている間に終了が決まったら later（問いでも確かめでも）。選べるものがなければ unavailable", async () => {
  assert.equal(await setup([null]).run(make({})), "later");
  assert.equal(await setup(["新しく始める", null]).run(make({ kind: "missing" })), "later");
  assert.equal(await setup([]).run(make({ kind: "busy", offer: null })), "unavailable");
});

test("使っている途中: ウィンドウがあれば［あとで］、閉じて使っていたなら［終了］で終える", async () => {
  const open = setup(["あとで"]);
  assert.deepEqual([await open.run(make({}), false), open.seen.quits], ["later", 0]);
  const closed = setup(["終了"], false);
  assert.deepEqual([await closed.run(make({}), false), closed.seen.quits], ["later", 1]);
  // 起動のときは、起動の手順が終える
  const starting = setup(["終了"], false);
  assert.deepEqual([await starting.run(make({})), starting.seen.quits], ["later", 0]);
});
