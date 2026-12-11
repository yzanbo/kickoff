import { test } from "vitest";
import assert from "node:assert/strict";
import { makeWorktreePrNotice } from "@shared/git/testing";
import { prNoticeKey } from "@shared/worktrees/prNotice";
import { nextAutoNotice, requestedNotice } from "./prNoticeHostModel";

const worktreePrNotice = ({ number, dismissed = false, cleaning = false }: { number: number; dismissed?: boolean; cleaning?: boolean }) =>
  makeWorktreePrNotice(number, { dismissed, cleaning });

test("ひとりでに開くのは、まだ閉じていない・このウィンドウでまだ開いていない最初の知らせ", () => {
  const a = worktreePrNotice({ number: 1, dismissed: true });
  const b = worktreePrNotice({ number: 2 });
  const c = worktreePrNotice({ number: 3 });
  assert.equal(nextAutoNotice([a, b, c], new Set(), false), b);
  assert.equal(nextAutoNotice([a, b, c], new Set([prNoticeKey(b)]), false), c);
  assert.equal(nextAutoNotice([a, b], new Set([prNoticeKey(b)]), false), null);
});

test("ダイアログを開いている間は、次の知らせをひとりでに開かない", () => {
  assert.equal(nextAutoNotice([worktreePrNotice({ number: 2 })], new Set(), true), null);
});

test("印から頼まれたら、閉じた知らせも開き直す。一覧から消えた知らせは開かない", () => {
  const a = worktreePrNotice({ number: 1, dismissed: true });
  assert.equal(requestedNotice([a], prNoticeKey(a)), a);
  assert.equal(requestedNotice([a], "1:/w/b99:99"), null);
  assert.equal(requestedNotice([a], null), null);
});

test("片付け中の知らせは、ひとりでにも印からも開かない", () => {
  const cleaning = worktreePrNotice({ number: 2, cleaning: true });
  const next = worktreePrNotice({ number: 3 });
  assert.equal(nextAutoNotice([cleaning, next], new Set(), false), next);
  assert.equal(requestedNotice([cleaning], prNoticeKey(cleaning)), null);
});
