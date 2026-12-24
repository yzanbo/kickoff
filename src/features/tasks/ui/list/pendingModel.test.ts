import assert from "node:assert/strict";
import { test } from "vitest";
import { makePendingFolder } from "@shared/tasks/testing";
import { importableOf, importChatsText, importLabelOf, importNoticeOf, importNotesOf, importTitleOf, needsImportConfirm } from "./pendingModel";

const backup = { state: "implementing" as const, steps_total: 3, steps_checked: 1 };
const chat = { id: 7, title: "0083_【仕様済】移したもの", archived: false };

test("取り込み待ちの行: 控えがあれば［控えから戻す］、なければ［取り込む］。同じ番号のタスクがあるものは取り込めない", () => {
  assert.equal(importLabelOf({ backup }), "控えから戻す");
  assert.equal(importLabelOf({ backup: null }), "取り込む");
  const list = [makePendingFolder("0001_写し", { duplicate: true }), makePendingFolder("0002_新しい")];
  assert.deepEqual(importableOf(list).map((p) => p.folder), ["0002_新しい"]);
});

test("1 つ取り込むときは、名前が変わる（印を外す・チャットをつなぐ）ときだけ確かめる", () => {
  assert.equal(needsImportConfirm(makePendingFolder("0005_控えあり", { backup })), false);
  assert.equal(needsImportConfirm(makePendingFolder("0083_【仕様済】移したもの")), true);
  assert.equal(needsImportConfirm(makePendingFolder("0084_印なし", { chats: [chat] })), true);
  // 控えがあるのに使えないときは、ステップなどが戻らないので先に聞く
  assert.equal(needsImportConfirm(makePendingFolder("0085_読めない控え", { backup_problem: "unreadable" })), true);
  assert.equal(needsImportConfirm(makePendingFolder("0086_新しい控え", { backup_problem: "too_new" })), true);
});

test("確かめの題と説明: 1 件は番号と名前、まとめては件数。説明は当てはまるものだけ", () => {
  const marked = makePendingFolder("0083_【仕様済】移したもの", { chats: [chat] });
  assert.equal(importTitleOf([marked]), "「0083 移したもの」を取り込みますか？");
  assert.equal(importTitleOf([marked, makePendingFolder("0005_控えあり")]), "取り込み待ちの 2 件を取り込みますか？");
  assert.deepEqual(importNotesOf([makePendingFolder("0005_控えあり", { backup })], 0), ["控えのあるものは、控えのとおり（状態・ステップ・参考資料・記録）に戻します。"]);
  const notes = importNotesOf([marked], 2);
  assert.equal(notes.length, 3);
  assert.match(notes[0] ?? "", /印/);
  assert.match(notes[1] ?? "", /チャットをつなぎ/);
  assert.equal(notes[2], "同じ番号のタスクがある 2 件は取り込みません。");
  assert.equal(importChatsText({ chats: [chat, { id: 8, title: "0083 続き", archived: true }] }), "0083_【仕様済】移したもの、0083 続き（アーカイブ済み）");
  const problems = importNotesOf([makePendingFolder("0085_読めない", { backup_problem: "unreadable" }), makePendingFolder("0086_新しい", { backup_problem: "too_new" })], 0);
  assert.equal(problems.length, 2);
  assert.match(problems[0] ?? "", /読めない控えは中身を使わず、別の名前で残します/);
  assert.match(problems[1] ?? "", /新しい Kickoff の形の控えは中身を使わず、書き直さずに残します/);
});

test("結果のお知らせ: 取り込めなかったもの・読めない控えを残したものがあるときだけ、件数とフォルダごとの理由・残した名前", () => {
  assert.equal(importNoticeOf({ imported: [2], failed: [], kept_backups: [], dropped_waits: [] }), null);
  assert.deepEqual(importNoticeOf({ imported: [2], failed: [{ folder: "0001_写し", error: "同じ番号" }], kept_backups: [], dropped_waits: [] }), {
    title: "1 件を取り込み、1 件は取り込めませんでした",
    message: "・0001_写し: 同じ番号",
  });
  assert.deepEqual(importNoticeOf({ imported: [2], failed: [], kept_backups: [], dropped_waits: [{ number: 2, target: 126, reason: "先に入るため", why: "同じ相手が 2 つあります" }] }), {
    title: "入れなかった完了待ちがあります",
    message: "・0002 が 0126 を待つ（先に入るため）: 同じ相手が 2 つあります",
  });
  assert.equal(importNoticeOf({ imported: [], failed: [{ folder: "ない", error: "見つかりません" }], kept_backups: [], dropped_waits: [] })?.title, "取り込めませんでした");
  const kept = { folder: "0005_読めない", file: ".kickoff-task.unreadable-20260102T030405000Z.json" };
  assert.deepEqual(importNoticeOf({ imported: [5], failed: [], kept_backups: [kept], dropped_waits: [] }), {
    title: "読めない控えを別の名前で残しました",
    message: "・0005_読めない/.kickoff-task.unreadable-20260102T030405000Z.json",
  });
  assert.deepEqual(importNoticeOf({ imported: [5], failed: [{ folder: "0001_写し", error: "同じ番号" }], kept_backups: [kept], dropped_waits: [] }), {
    title: "1 件を取り込み、1 件は取り込めませんでした",
    message: "・0001_写し: 同じ番号\n\n読めない控えは別の名前で残しました:\n・0005_読めない/.kickoff-task.unreadable-20260102T030405000Z.json",
  });
});
