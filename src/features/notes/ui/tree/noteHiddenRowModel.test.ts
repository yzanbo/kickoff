import { test } from "vitest";
import assert from "node:assert/strict";
import { joinNamings } from "@shared/foundation/pathNames";
import type { NoteEntry } from "@shared/notes/types";
import { hiddenMoveTarget, hiddenRowCount, hiddenRowForcedOpen } from "./noteHiddenRowModel";

const entry = (path: string, dir = false): NoteEntry => ({ path, dir, modified_at: "2026-12-01T00:00:00.000Z" });
const entries = [entry("パスワード.md"), entry("面談", true), entry("面談/A社の面談.md"), entry("面談/B社.md"), entry(".memo.md"), entry(".secret", true)];

test("hiddenRowCount: 探していなければ中のノートの数（フォルダの中も数え、フォルダと隠しファイルは数えない）", () => {
  assert.equal(hiddenRowCount(entries, "", joinNamings([])), 3);
  assert.equal(hiddenRowCount([], "", joinNamings([])), 0);
});

test("hiddenRowCount: 探していれば名前の当てはまる数、一覧がまだ届いていなければ null", () => {
  assert.equal(hiddenRowCount(entries, "面談", joinNamings([])), 1);
  assert.equal(hiddenRowCount(entries, "memo", joinNamings([])), 0);
  assert.equal(hiddenRowCount(undefined, "", joinNamings([])), null);
});

test("hiddenRowForcedOpen: 探している間で、当てはまるノートがあるときだけ開く", () => {
  assert.equal(hiddenRowForcedOpen("面談", 1), true);
  assert.equal(hiddenRowForcedOpen("面談", 0), false);
  assert.equal(hiddenRowForcedOpen("面談", null), false);
  assert.equal(hiddenRowForcedOpen(" ", 3), false);
});

test("hiddenMoveTarget: 同じ持ち主の「AI に見せないノートへ移す」。使えない間だけ押せない印を付ける", () => {
  assert.deepEqual(hiddenMoveTarget(3), { projectId: 3, area: "ai_hidden", name: "AI に見せないノート", label: "AI に見せないノートへ移す" });
  assert.deepEqual(hiddenMoveTarget(3, true), { projectId: 3, area: "ai_hidden", name: "AI に見せないノート", label: "AI に見せないノートへ移す", disabled: true });
});
