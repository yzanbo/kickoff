import assert from "node:assert/strict";
import { test } from "vitest";
import { listsFromRounds, oneGoalPerList, stepListsProblem, type BackupStep, type ReadStep } from "./backupSteps";

/** 読んだままの控えの行（回を持つ前の控えは round で分かれ、list を持たない） */
const read = (text: string, patch: Partial<ReadStep> = {}): ReadStep => ({ text, round: 1, list: null, goal: false, checked_at: null, checked_by: null, ...patch });
const step = (text: string, patch: Partial<BackupStep> = {}): BackupStep => ({ text, list: 0, goal: false, checked_at: null, checked_by: null, ...patch });
const at = "2026-11-01T00:00:00.000Z";

test("回ごとの控え: 実行のステップのある回だけを「実装 N」にし（番号を詰める）、いちばん下の行を完了条件にする", () => {
  // レビューの観点（kind: review の行）は、読む側（backup.ts）が先に分けてレビューの記録へ移すので、ここには来ない
  const steps = [
    read("前 a", { checked_at: "2026-11-03T00:00:00.000Z", checked_by: "ai" }),
    read("前 b", { checked_at: "2026-11-02T00:00:00.000Z", checked_by: "ai" }),
    read("いま", { round: 3 }),
  ];
  const { step_lists, steps: listed } = listsFromRounds(steps, { round: 3, state: "implementing", steps_confirmed_at: "2026-11-04T00:00:00.000Z", at });
  // 前の回は、その回のいちばん早いチェックで確定済み。いまの回は確定の記録のまま。いまのリストにした時刻はどれも at（同じ時刻なので、後に作ったいまの回のリストが、いまのリスト）
  assert.deepEqual(
    step_lists.map((l) => [l.kind, l.number, l.confirmed_at, l.created_at, l.used_at]),
    [
      ["impl", 1, "2026-11-02T00:00:00.000Z", at, at],
      ["impl", 2, "2026-11-04T00:00:00.000Z", at, at],
    ],
  );
  assert.deepEqual(
    listed.map((s) => [s.text, s.list, s.goal]),
    [
      ["前 a", 0, false],
      ["前 b", 0, true],
      ["いま", 1, true],
    ],
  );
});

test("回ごとの控え: いまの回は仕様作成なら確定前（下書き）。チェックのない前の回は、時刻の分からない at で確定済みにする", () => {
  const steps = [read("前"), read("下書き", { round: 2 })];
  assert.deepEqual(
    listsFromRounds(steps, { round: 2, state: "spec_writing", steps_confirmed_at: "2026-11-04T00:00:00.000Z", at }).step_lists.map((l) => l.confirmed_at),
    [at, null],
  );
  assert.deepEqual(listsFromRounds([], { round: 1, state: "implementing", steps_confirmed_at: null, at }), { step_lists: [], steps: [] });
});

test("完了条件は 1 つのリストに 1 つ（いちばん下の印だけ残す）", () => {
  const steps = [step("a", { goal: true }), step("b", { goal: true }), step("c", { list: 1 })];
  assert.deepEqual(
    oneGoalPerList(steps).map((s) => [s.text, s.list, s.goal]),
    [
      ["a", 0, false],
      ["b", 0, true],
      ["c", 1, false],
    ],
  );
});

test("合わない控え: リストの種類と番号が重なる・リストのない行・ないリストを指す行は理由を返す", () => {
  const impl = { kind: "impl" as const, number: 1, finding_count: null, created_at: at, used_at: at, confirmed_at: null };
  assert.equal(stepListsProblem([impl], [read("a", { list: 0 })]), null);
  assert.equal(stepListsProblem([impl, impl], []), "ステップのリストの種類と番号が重なっています");
  assert.equal(stepListsProblem([impl], [read("a")]), "リストのないステップがあります");
  assert.equal(stepListsProblem([impl], [read("a", { list: 1 })]), "リストのないステップがあります");
});
