import assert from "node:assert/strict";
import { test } from "vitest";
import type { TaskBranchRecord } from "@/features/tasks/core/db/taskBranches";
import { driftOf, nextRecord, type BranchReading } from "./recordModel";

const [T0, T1] = ["2026-12-01T00:00:00.000Z", "2026-12-02T00:00:00.000Z"];
const row = (patch: Partial<TaskBranchRecord> = {}): TaskBranchRecord => ({ name: "feat", tip: "aaa", remote: "origin", remote_branch: "feat", remote_repo: "github.com/me/app", recorded_at: T0, ...patch });
const read = (patch: Partial<BranchReading> = {}): BranchReading => ({ name: "feat", tip: "aaa", tracking: { remote: "origin", branch: "feat" }, repo: "github.com/me/app", ...patch });
const nameOnly = read({ tip: null, tracking: null, repo: null });
const unset = { remote: null, remote_branch: null };

test("nextRecord: 変わったときだけ書き替え、読めなかったもの・消えた設定で前の値を消さない", () => {
  const cases: [string, TaskBranchRecord | undefined, BranchReading, TaskBranchRecord | null][] = [
    ["前の行がなければ足す", undefined, read(), row({ recorded_at: T1 })],
    ["前の行がなければ、名前だけでも足す", undefined, nameOnly, row({ ...unset, tip: null, remote_repo: null, recorded_at: T1 })],
    ["同じなら時刻も変えない", row(), read(), null],
    ["先が進んだ", row(), read({ tip: "bbb" }), row({ tip: "bbb", recorded_at: T1 })],
    ["追いかけ先が替わった", row({ remote_branch: "develop" }), read(), row({ recorded_at: T1 })],
    ["リポジトリが替わった", row({ remote_repo: "github.com/me/old" }), read(), row({ recorded_at: T1 })],
    ["名前だけなら前の値を残す", row(), nameOnly, null],
    ["名前だけの行に、あとから読めた", row({ ...unset, tip: null, remote_repo: null }), read(), row({ recorded_at: T1 })],
    ["追いかけ先の設定が消えたら、先だけを新しくする", row(), read({ tip: "bbb", tracking: null, repo: null }), row({ tip: "bbb", recorded_at: T1 })],
    ["追いかけ先の設定が消えただけなら、何もしない", row(), read({ tracking: null, repo: null }), null],
    ["もともと追いかけ先がなければ、リポジトリは新しくする", row({ ...unset, remote_repo: null }), read({ tracking: null }), row({ ...unset, recorded_at: T1 })],
  ];
  for (const [label, before, reading, want] of cases) assert.deepEqual(nextRecord(before, reading, T1), want, label);
});

test("driftOf: 記録した先の続きで、まだ取り込まれていないときだけ added（迷ったら別の作業かもしれないほうへ倒す）", () => {
  const cases: [Parameters<typeof driftOf>, ReturnType<typeof driftOf>][] = [
    [["a", "a", null], "same"],
    [[null, "a", null], "unknown"],
    [["a", null, null], "unknown"],
    [["a", "b", null], "unknown"],
    [["a", "b", { descends: true, merged: false }], "added"],
    [["a", "b", { descends: true, merged: true }], "other"],
    [["a", "b", { descends: false, merged: false }], "other"],
    [["a", "b", { descends: false, merged: true }], "other"],
  ];
  for (const [args, want] of cases) assert.equal(driftOf(...args), want, JSON.stringify(args));
});
