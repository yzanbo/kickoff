import assert from "node:assert/strict";
import { test } from "vitest";
import { noticeTextOf } from "./noticeModel";

const NOW = new Date(2026, 11, 23, 12);
const last_backup_at = new Date(2026, 11, 21, 9, 5).toISOString();

test("知らせの文: 壊れている・取れていない。控えがなければ、そう書く", () => {
  assert.deepEqual(noticeTextOf({ kind: "damaged", last_backup_at }, NOW), {
    title: "Kickoff のデータベースの一部が壊れています",
    lines: [{ text: "いちばん新しい控えは 12月21日 09:05 のものです。直るまで、新しい控えは取りません。", path: null }],
    restore: "12/21 の控えに戻す",
    dismiss: "このまま使う",
  });
  const none = noticeTextOf({ kind: "damaged", last_backup_at: null }, NOW);
  assert.deepEqual([none.lines[0].text, none.restore], ["控えはまだありません。", null]);
  assert.deepEqual(noticeTextOf({ kind: "overdue", last_backup_at, days: 3, reason: "ディスクの空きが足りません" }, NOW), {
    title: "データベースの控えを 3 日取れていません",
    lines: [{ text: "ディスクの空きが足りません。いちばん新しい控えは 12月21日 09:05 のものです。", path: null }],
    restore: null,
    dismiss: "閉じる",
  });
});

test("戻したあとの知らせ: 控えの時点に戻ったものと、残したものの場所を並べる。新しく始めたなら、残したものだけ", () => {
  const leftovers = [{ text: "残しました。", path: "/data/kickoff.db.broken-1" }];
  const restored = noticeTextOf({ kind: "replaced", backup_at: last_backup_at, leftovers }, NOW);
  assert.deepEqual([restored.title, restored.lines.length, restored.lines.at(-1), restored.dismiss], ["12月21日 09:05 の控えに戻しました", 5, leftovers[0], "閉じる"]);
  assert.deepEqual(noticeTextOf({ kind: "replaced", backup_at: null, leftovers }, NOW).lines, leftovers);
});
