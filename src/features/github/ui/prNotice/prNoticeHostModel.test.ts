import { test } from "vitest";
import assert from "node:assert/strict";
import type { WorktreePrNotice } from "@shared/git/types";
import { nextAutoNotice, requestedNotice } from "./prNoticeHostModel";

const worktreePrNotice = ({ number, dismissed = false }: { number: number; dismissed?: boolean }): WorktreePrNotice => ({
  project_id: 1,
  worktree: `/repo-worktrees/b${number}`,
  branch: `b${number}`,
  pr: { number, title: `PR ${number}`, url: `https://github.com/o/r/pull/${number}`, state: "MERGED" },
  dismissed,
});
const keyOf = (n: WorktreePrNotice) => `${n.project_id}:${n.pr.number}`;

test("ひとりでに開くのは、まだ閉じていない・このウィンドウでまだ開いていない最初の知らせ", () => {
  const a = worktreePrNotice({ number: 1, dismissed: true });
  const b = worktreePrNotice({ number: 2 });
  const c = worktreePrNotice({ number: 3 });
  assert.equal(nextAutoNotice([a, b, c], new Set(), false, keyOf), b);
  assert.equal(nextAutoNotice([a, b, c], new Set([keyOf(b)]), false, keyOf), c);
  assert.equal(nextAutoNotice([a, b], new Set([keyOf(b)]), false, keyOf), null);
});

test("ダイアログを開いている間は、次の知らせをひとりでに開かない", () => {
  assert.equal(nextAutoNotice([worktreePrNotice({ number: 2 })], new Set(), true, keyOf), null);
});

test("印から頼まれたら、閉じた知らせも開き直す。一覧から消えた知らせは開かない", () => {
  const a = worktreePrNotice({ number: 1, dismissed: true });
  assert.equal(requestedNotice([a], keyOf(a), keyOf), a);
  assert.equal(requestedNotice([a], "1:99", keyOf), null);
  assert.equal(requestedNotice([a], null, keyOf), null);
});
