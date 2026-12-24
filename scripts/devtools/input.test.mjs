import assert from "node:assert/strict";
import { test } from "vitest";
import { click } from "./input.mjs";

/** 測った場所と、押した瞬間に外したかを順に返す画面（押した場所を残す） */
function fakePage(answers) {
  const pressed = [];
  return {
    pressed,
    evaluate: async () => answers.shift(),
    send: async (_method, { type, x, y, clickCount }) => void (type === "mousePressed" && pressed.push([x, y, clickCount])),
  };
}

test("押す瞬間に場所がずれて外したら、測り直して押す。当たれば 1 回で終わる", async () => {
  const moved = fakePage([{ x: 10, y: 40 }, true, { x: 10, y: 8 }, false]);
  await click(moved, "el");
  assert.deepEqual(moved.pressed, [[10, 40, 1], [10, 8, 1]]);

  const still = fakePage([{ x: 5, y: 5 }, false]);
  await click(still, "el", { times: 2 });
  assert.deepEqual(still.pressed, [[5, 5, 1], [5, 5, 2]]);
});

test("ほかの物に隠れていれば押さずに断り、動き続けて外し続ければ 5 回で断る", async () => {
  const hidden = fakePage([null]);
  await assert.rejects(click(hidden, "el"), /ほかの物に隠れています: el/);
  assert.deepEqual(hidden.pressed, []);

  const moving = fakePage(Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? { x: i, y: 0 } : true)));
  await assert.rejects(click(moving, "el"), /5 回とも外しました: el/);
  assert.equal(moving.pressed.length, 5);
});
