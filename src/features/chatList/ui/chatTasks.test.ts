import assert from "node:assert/strict";
import { test } from "vitest";
import type { BucketHead } from "./buckets";
import { taskDropTargetOf } from "./chatTasks";

const task63 = { number: 63, name: "タスク", state: "implementing" as const, state_changed_at: "2026-12-01T00:00:00Z" };

test("taskDropTargetOf: タスクのまとまりはそのタスク、タスクなしは外す（null）、ほかのまとまり・プロジェクトのないまとまりは落とし先にしない", () => {
  assert.deepEqual(taskDropTargetOf({ key: "p1/t:63", kind: "task", label: "0063 タスク", projectId: 1, task: task63 }), { projectId: 1, task: task63 });
  assert.deepEqual(taskDropTargetOf({ key: "p1/t:none", kind: "untasked", label: "タスクなし", projectId: 1 }), { projectId: 1, task: null });
  const others: BucketHead[] = [
    { key: "p1/ungrouped", kind: "ungrouped", label: "No Chat Group", projectId: 1 },
    { key: "t:63", kind: "task", label: "0063 タスク", task: task63 },
    { key: "p1/t:63", kind: "task", label: "0063 タスク", projectId: 1 },
  ];
  for (const head of others) assert.equal(taskDropTargetOf(head), undefined);
});
