import assert from "node:assert/strict";
import { test } from "vitest";
import { worktreeBaseLines, type WorktreeBaseStatus } from "./baseStatus";

const base = (patch: Partial<WorktreeBaseStatus> = {}): WorktreeBaseStatus => ({ name: "feat/a", state: "open", into: null, into_state: null, pending: 0, ...patch });
const merged = (patch: Partial<WorktreeBaseStatus> = {}) => base({ state: "merged", into: "main", into_state: "ready", ...patch });

test("元のブランチの行: 様子と、まだ取り込んでいないコミットの数を出す", () => {
  const cases: [WorktreeBaseStatus, string][] = [
    [base(), "元のブランチ: feat/a"],
    [base({ pending: 3 }), "元のブランチ: feat/a（まだ取り込んでいないコミットが 3 件）"],
    [base({ pending: null }), "元のブランチ: feat/a（取り込んでいないコミットの数は、調べられませんでした）"],
    [base({ state: "gone", pending: null }), "元のブランチ: feat/a（もうありません）"],
    [merged(), "元のブランチ: feat/a（main にマージ済み）"],
    [merged({ pending: 5 }), "元のブランチ: feat/a（main にマージ済み。main に、まだ取り込んでいないコミットが 5 件）"],
    [merged({ pending: null }), "元のブランチ: feat/a（main にマージ済み。取り込んでいないコミットの数は、調べられませんでした）"],
    [merged({ into_state: "behind", pending: null }), "元のブランチ: feat/a（main にマージ済み。main の最新を、まだ取ってきていません）"],
    [merged({ into_state: "removed", pending: null }), "元のブランチ: feat/a（main にマージ済み。main は、リモートにもうありません）"],
    [merged({ into: "feat/0", into_state: "missing", pending: null }), "元のブランチ: feat/a（feat/0 にマージ済み。feat/0 は手元にありません）"],
  ];
  for (const [status, line] of cases) assert.deepEqual(worktreeBaseLines({ base: status }), [line]);
});

test("元のブランチの行: 様子が付いていなければ出さない", () => {
  assert.deepEqual([worktreeBaseLines({}), worktreeBaseLines(undefined)], [[], []]);
});
