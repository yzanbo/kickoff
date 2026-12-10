import { test } from "vitest";
import assert from "node:assert/strict";
import type { NoteEntry } from "@shared/notes/types";
import { hiddenRowCount, hiddenRowForcedOpen } from "./noteHiddenRowModel";

const entry = (path: string, dir = false): NoteEntry => ({ path, dir, modified_at: "2026-12-01T00:00:00.000Z" });
const entries = [entry("パスワード.md"), entry("面談", true), entry("面談/A社の面談.md"), entry("面談/B社.md"), entry(".memo.md"), entry(".secret", true)];

test("hiddenRowCount: 探していなければ中のノートの数（フォルダの中も数え、フォルダと隠しファイルは数えない）", () => {
  assert.equal(hiddenRowCount(entries, ""), 3);
  assert.equal(hiddenRowCount([], ""), 0);
});

test("hiddenRowCount: 探していれば名前の当てはまる数、一覧がまだ届いていなければ null", () => {
  assert.equal(hiddenRowCount(entries, "面談"), 1);
  assert.equal(hiddenRowCount(entries, "memo"), 0);
  assert.equal(hiddenRowCount(undefined, ""), null);
});

test("hiddenRowForcedOpen: 探している間で、当てはまるノートがあるときだけ開く", () => {
  assert.equal(hiddenRowForcedOpen("面談", 1), true);
  assert.equal(hiddenRowForcedOpen("面談", 0), false);
  assert.equal(hiddenRowForcedOpen("面談", null), false);
  assert.equal(hiddenRowForcedOpen(" ", 3), false);
});
