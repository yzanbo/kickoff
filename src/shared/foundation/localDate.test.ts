import { test } from "vitest";
import assert from "node:assert/strict";
import { daysBetween, localDateOf } from "./localDate";

test("localDateOf: この Mac の暦の日付にする", () => {
  assert.equal(localDateOf(new Date(2026, 0, 5, 0, 0)), "2026-01-05");
  assert.equal(localDateOf(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
});

test("daysBetween: 月・年・うるう日をまたいで数え、前の日なら負になる", () => {
  assert.equal(daysBetween("2026-12-23", "2026-12-23"), 0);
  assert.equal(daysBetween("2026-12-23", "2027-01-22"), 30);
  assert.equal(daysBetween("2028-02-28", "2028-03-01"), 2);
  assert.equal(daysBetween("2026-12-23", "2026-12-22"), -1);
});
