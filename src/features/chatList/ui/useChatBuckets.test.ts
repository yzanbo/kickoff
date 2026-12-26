import assert from "node:assert/strict";
import { test } from "vitest";
import { taskListIds } from "./useChatBuckets";

test("taskListIds: タスクの一覧は、タスク別ならどのプロジェクトも、タスクの状態別ならつなぐタスクのある下書きのあるプロジェクトだけを読む", () => {
  assert.deepEqual(taskListIds(["task"], [1, 2], [2]), [1, 2]);
  assert.deepEqual(taskListIds(["task", "taskState"], [1, 2], [2]), [1, 2]);
  assert.deepEqual(taskListIds(["taskState", "status"], [1, 2], [2]), [2]);
  assert.deepEqual(taskListIds(["group"], [1, 2], [2]), []);
});
