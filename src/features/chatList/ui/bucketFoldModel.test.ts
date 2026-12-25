import assert from "node:assert/strict";
import { test } from "vitest";
import { TASK_PHASES, TASK_STATES, type TaskState } from "@shared/chat/chatTask";
import { opensByDefault } from "./bucketFoldModel";

test("覚えた開閉がなければ、完了・取消のタスクのまとまりは閉じておく（ほかの状態とタスクなしは開く）", () => {
  const task = (state: TaskState) => ({ kind: "task" as const, task: { number: 1, name: "a", state, state_changed_at: "2026-12-01T00:00:00Z" } });
  assert.deepEqual(TASK_STATES.map((s) => opensByDefault(task(s))), [...Array<boolean>(TASK_STATES.length - 2).fill(true), false, false]);
  assert.equal(opensByDefault({ kind: "untasked" }), true);
  assert.equal(opensByDefault({ kind: "archived" }), false);
});

test("覚えた開閉がなければ、タスクの状態の見出しも完了・取消だけを閉じておく", () => {
  const closed = [...TASK_PHASES, null].filter((taskPhase) => !opensByDefault({ kind: "taskPhase", taskPhase }));
  assert.deepEqual(closed, ["done", "cancelled"]);
});
