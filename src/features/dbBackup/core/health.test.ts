import assert from "node:assert/strict";
import { test } from "vitest";
import { HEALTHY, noticeOf } from "./health";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 23, 12);
const iso = (at: number) => new Date(at).toISOString();

test("壊れている: 見つけたあとに控えが取れるまで知らせる。閉じると 1 日だけ出さない", () => {
  const health = { ...HEALTHY, damagedAt: NOW - 2 * DAY };
  const times = { now: NOW, last: NOW - 3 * DAY, since: null };
  const notice = { kind: "damaged", last_backup_at: iso(NOW - 3 * DAY) };
  assert.deepEqual(noticeOf(health, times), notice);
  assert.deepEqual(noticeOf(health, { ...times, last: null }), { kind: "damaged", last_backup_at: null });
  assert.equal(noticeOf({ ...health, dismissedAt: NOW - DAY + 1 }, times), null);
  assert.deepEqual(noticeOf({ ...health, dismissedAt: NOW - DAY }, times), notice);
  // 見つけたあとの控えがある（控えに戻した DB に、前の覚えが残っている）
  assert.equal(noticeOf(health, { ...times, last: NOW - DAY }), null);
});

test("控えを取れない: 3 日続いてから知らせる。取れているあいだ・まだ試していないあいだは出さない", () => {
  const health = { ...HEALTHY, failure: "ディスクの空きが足りません" };
  const last = NOW - 3 * DAY;
  assert.deepEqual(noticeOf(health, { now: NOW, last, since: null }), { kind: "overdue", last_backup_at: iso(last), days: 3, reason: "ディスクの空きが足りません" });
  assert.equal(noticeOf(health, { now: NOW - 1, last, since: null }), null);
  // 何日も開かなかっただけ（まだ試していない）
  assert.equal(noticeOf(HEALTHY, { now: NOW, last: NOW - 30 * DAY, since: null }), null);
  // 控えが 1 つもなければ、取り始めた日から数える
  assert.deepEqual(noticeOf(health, { now: NOW, last: null, since: NOW - 4 * DAY - HOUR }), { kind: "overdue", last_backup_at: null, days: 4, reason: "ディスクの空きが足りません" });
  assert.equal(noticeOf(health, { now: NOW, last: null, since: NOW - DAY }), null);
  assert.equal(noticeOf(health, { now: NOW, last: null, since: null }), null);
});
