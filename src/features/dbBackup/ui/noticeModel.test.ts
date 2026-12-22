import assert from "node:assert/strict";
import { test } from "vitest";
import { noticeTextOf } from "./noticeModel";

const NOW = new Date(2026, 11, 23, 12);
const last_backup_at = new Date(2026, 11, 21, 9, 5).toISOString();

test("知らせの文: 壊れている・取れていない。控えがなければ、そう書く", () => {
  assert.deepEqual(noticeTextOf({ kind: "damaged", last_backup_at }, NOW), {
    title: "Kickoff のデータベースの一部が壊れています",
    detail: "いちばん新しい控えは 12月21日 09:05 のものです。直るまで、新しい控えは取りません。",
    dismiss: "このまま使う",
  });
  assert.equal(noticeTextOf({ kind: "damaged", last_backup_at: null }, NOW).detail, "控えはまだありません。");
  assert.deepEqual(noticeTextOf({ kind: "overdue", last_backup_at, days: 3, reason: "ディスクの空きが足りません" }, NOW), {
    title: "データベースの控えを 3 日取れていません",
    detail: "ディスクの空きが足りません。いちばん新しい控えは 12月21日 09:05 のものです。",
    dismiss: "閉じる",
  });
});
