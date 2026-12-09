import assert from "node:assert/strict";
import { test } from "vitest";
import { compareTasks, type TaskState } from "./chatTask";

test("一覧の並び: 実行中 → 実行待ち → 検討中 → 済 → 取消。中は番号の小さい順、済・取消は新しい順", () => {
  const t = (number: number, state: TaskState, at = "2026-12-01T00:00:00.000Z") => ({ number, state, state_changed_at: at });
  const list = [
    t(5, "considering"),
    t(3, "done", "2026-12-01T00:00:00.000Z"),
    t(10, "running"),
    t(2, "running"),
    t(7, "cancelled"),
    t(4, "done", "2026-12-05T00:00:00.000Z"),
    t(9, "ready"),
  ].sort(compareTasks);
  assert.deepEqual(
    list.map((x) => x.number),
    [2, 10, 9, 5, 4, 3, 7],
  );
});
