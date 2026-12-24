import assert from "node:assert/strict";
import { test } from "vitest";
import { assertWithin, slowdownOf, timeLimitMs, timeOf } from "./timeLimit";

test("slowdownOf: 中央値を混んでいないときの時間で割り、速いときも 1 より小さくしない", () => {
  assert.equal(slowdownOf([18, 9, 27], 9), 2);
  assert.equal(slowdownOf([4, 5, 6], 9), 1);
  // 1 回だけ遅れても中央値は動かない
  assert.equal(slowdownOf([9, 100, 9], 9), 1);
});

test("timeLimitMs: 上限は混んでいないときの値より小さくならない", () => {
  assert.ok(timeLimitMs(300) >= 300);
});

test("assertWithin: 上限を超えたら測り直し、どの回も超えたときだけ、測った時間を全部並べて落とす", () => {
  /** took の順に、かかった時間を返す（測った回数は、残りで分かる） */
  const measured = (...took: number[]) => {
    const rest = [...took];
    return { rest, run: () => assertWithin(300, "読み取り", () => rest.shift() ?? 0, (baseMs) => baseMs) };
  };
  const quick = measured(299, 1);
  quick.run();
  assert.deepEqual(quick.rest, [1]);
  // 測っている間だけ混んだ
  const crowded = measured(900, 300, 299);
  crowded.run();
  assert.deepEqual(crowded.rest, []);
  assert.throws(measured(900, 800, 700, 1).run, /読み取り: 900ms（上限 300ms）・800ms（上限 300ms）・700ms（上限 300ms）/);
});

test("timeOf: 渡した処理を 1 回だけ流し、かかった時間を返す", () => {
  let runs = 0;
  assert.ok(timeOf(() => void runs++) >= 0);
  assert.equal(runs, 1);
});
