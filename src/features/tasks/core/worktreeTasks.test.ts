import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import type { TaskRow } from "./db/tasks";
import { createWorktreeTasks } from "./worktreeTasks";

test("そこを使うチャットのタスクと、同じリポジトリのプロジェクトのブランチの記録を合わせ、同じタスクは 1 つにする", () => {
  const task = (id: number, project_id: number) => ({ id, project_id, number: id, folder: `000${id}_仕事 ${id}`, state: "implementing" }) as TaskRow;
  const rows = [task(1, 1), task(2, 1), task(3, 9)];
  const byId = (id: number) => rows.find((t) => t.id === id);
  const tasksOf = createWorktreeTasks({ linkOf: (chat) => (chat.id === 10 ? { task: rows[1] } : null), named: (branch) => (branch === "feat" ? [{ task_id: 2 }, { task_id: 1 }, { task_id: 3 }, { task_id: 99 }] : []), byId });
  const projectIds = new Set([1, 2]);
  assert.deepEqual(tasksOf({ branch: "feat", projectIds, chats: [makeChat(10), makeChat(11)] }).map((t) => [t.number, t.name]), [[1, "仕事 1"], [2, "仕事 2"]]);
  assert.deepEqual(tasksOf({ branch: null, projectIds, chats: [] }), []);
});
