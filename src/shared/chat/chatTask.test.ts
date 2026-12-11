import assert from "node:assert/strict";
import { test } from "vitest";
import { compareTasks, taskNumberLabel, taskTitle, type TaskState } from "./chatTask";

test("一覧の並び: 流れの順（検討中 → 実行待ち → 実行中 → レビュー待ち → レビュー中 → 確認待ち → 完了 → 取消）。中は番号の小さい順、完了・取消は新しい順", () => {
  const t = (number: number, state: TaskState, at = "2026-12-01T00:00:00.000Z") => ({ number, state, state_changed_at: at });
  const list = [
    t(5, "considering"),
    t(3, "done", "2026-12-01T00:00:00.000Z"),
    t(10, "running"),
    t(2, "running"),
    t(7, "cancelled"),
    t(4, "done", "2026-12-05T00:00:00.000Z"),
    t(9, "ready"),
    t(13, "confirming"),
    t(12, "reviewing"),
    t(11, "review_waiting"),
  ].sort(compareTasks);
  assert.deepEqual(
    list.map((x) => x.number),
    [5, 9, 2, 10, 11, 12, 13, 4, 3, 7],
  );
});

test("taskNumberLabel: ほかのプロジェクトと区別が要る所はプロジェクトの名前を前に付け、なければ番号だけ", () => {
  assert.equal(taskNumberLabel(63, "kickoff"), "kickoff 0063");
  assert.equal(taskNumberLabel(1, "共通"), "共通 0001");
  assert.equal(taskNumberLabel(63, null), "0063");
  assert.equal(taskNumberLabel(63, ""), "0063");
});

test("taskTitle: 4 桁にそろえた番号に名前を続け、プロジェクトの名前は付けない", () => {
  assert.equal(taskTitle({ number: 63, name: "ツールパネルでタスクを管理する" }), "0063 ツールパネルでタスクを管理する");
  assert.equal(taskTitle({ number: 12345, name: "長い番号" }), "12345 長い番号");
});
