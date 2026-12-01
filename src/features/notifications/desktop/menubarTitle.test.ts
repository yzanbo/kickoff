import assert from "node:assert/strict";
import { test } from "vitest";
import { menubarTitle } from "./menubarTitle";

const counts = { running: 2, unread: 0, needs_input: 1 };
const ALL = ["needs_input", "unread", "running"] as const;

test("menubarTitle: 選んだ状態の数を 作業中・未読・回答待ち の順に状態の色（ANSI の 16 色）で並べ、0 は出さない", () => {
  assert.equal(menubarTitle({ counts, shown: ALL, dev: false }), "\x1b[36m2 \x1b[33m1\x1b[0m");
  assert.equal(menubarTitle({ counts: { running: 1, unread: 4, needs_input: 0 }, shown: ["unread"], dev: false }), "\x1b[32m4\x1b[0m");
});

test("menubarTitle: 開発版は末尾に DEV（色を戻してから）。数を出さない・全部 0 ならアイコンだけ（開発版は DEV だけ）", () => {
  assert.equal(menubarTitle({ counts, shown: ["needs_input"], dev: true }), "\x1b[33m1\x1b[0m DEV");
  assert.equal(menubarTitle({ counts, shown: [], dev: false }), "");
  assert.equal(menubarTitle({ counts: { running: 0, unread: 0, needs_input: 0 }, shown: ALL, dev: true }), "DEV");
});
