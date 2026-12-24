import assert from "node:assert/strict";
import { test } from "vitest";
import { laidOut, seesBottom } from "./seenView";

const bottom = { clientWidth: 600, clientHeight: 400, scrollHeight: 2000, scrollTop: 1600 };
const passive = { focused: true, acted: false, slackPx: 80 };

test("seesBottom: 下端から余白より近ければ一番下、離れていれば途中", () => {
  assert.equal(seesBottom(bottom, passive), true);
  assert.equal(seesBottom({ ...bottom, scrollTop: 1521 }, passive), true);
  assert.equal(seesBottom({ ...bottom, scrollTop: 1520 }, passive), false);
  assert.equal(seesBottom({ ...bottom, scrollTop: 0 }, { ...passive, acted: true }), false);
});

test("seesBottom: フォーカスがなくても、自分で操作したなら見ている。開いた・届いただけなら見ていない", () => {
  assert.equal(seesBottom(bottom, { ...passive, focused: false }), false);
  assert.equal(seesBottom(bottom, { ...passive, focused: false, acted: true }), true);
});

test("seesBottom: 最大化したパネルに覆われて幅か高さが 0 なら、一番下の計算になっても見ていない", () => {
  const covered = [
    { clientWidth: 0, clientHeight: 0, scrollHeight: 0, scrollTop: 0 },
    { ...bottom, clientWidth: 0 },
    { ...bottom, clientHeight: 0, scrollTop: 2000 },
  ];
  for (const box of covered) {
    assert.equal(laidOut(box), false);
    assert.equal(seesBottom(box, passive), false);
    assert.equal(seesBottom(box, { ...passive, acted: true }), false);
  }
});
