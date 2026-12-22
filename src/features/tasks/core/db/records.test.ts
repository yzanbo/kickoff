import assert from "node:assert/strict";
import { onTestFinished, test } from "vitest";
import { manualClock } from "@/foundation/core/testing/manualClock";
import { testStore } from "@/app/core/testing/testStore";
import { createTaskRecords } from "./records";
import { createTaskStore } from "./tasks";

test("いちばん新しい状態の移り変わり: ほかの記録が後ろにあっても最後の state の行を返し（なければ undefined）、索引を新しい方から読んで並べ直さない", () => {
  const store = testStore();
  onTestFinished(() => store.close());
  const clock = manualClock(Date.parse("2026-12-01T00:00:00.000Z"));
  const project = store.projects.create({ name: "p", repo_path: "/tmp/p", provider: "claude" });
  const tasks = createTaskStore(store.db, clock);
  const records = createTaskRecords(store.db, clock);
  const task = tasks.insert({ project_id: project.id, number: 1, folder: "0001_記録", state: "done" });
  const other = tasks.insert({ project_id: project.id, number: 2, folder: "0002_ほか", state: "implementing" });
  assert.equal(records.events.lastStateChange(task.id), undefined);

  records.events.restore(task.id, [
    { from: "spec_writing", to: "impl_waiting", reason: null, actor: "user", at: "2026-12-01T00:01:00.000Z" },
    { from: "impl_review_checking", to: "done", reason: null, actor: "ai", at: "2026-12-01T00:02:00.000Z" },
  ]);
  records.events.add(task.id, "user", { kind: "renamed", from: "記録", to: "記録 2" });
  records.events.restore(other.id, [{ from: "impl_waiting", to: "implementing", reason: null, actor: "ai", at: "2026-12-01T00:03:00.000Z" }]);
  assert.deepEqual(records.events.lastStateChange(task.id), { from: "impl_review_checking", to: "done", reason: null, actor: "ai", at: "2026-12-01T00:02:00.000Z" });
  assert.deepEqual(records.events.lastStateChange(task.id), records.events.stateChanges(task.id).at(-1));

  // 新しい順に 1 行ずつ読み、途中で止めても次の読みは初めから
  for (const row of records.events.stateChangesNewestFirst(task.id)) {
    assert.equal(row.to, "done");
    break;
  }
  assert.deepEqual([...records.events.stateChangesNewestFirst(task.id)], records.events.stateChanges(task.id).reverse());

  const plan = (store.db.prepare("EXPLAIN QUERY PLAN SELECT * FROM task_events WHERE task_id = ? AND kind = 'state' ORDER BY id DESC LIMIT 1").all(task.id) as { detail: string }[])
    .map((r) => r.detail)
    .join("\n");
  assert.match(plan, /USING INDEX idx_task_events_task/);
  assert.doesNotMatch(plan, /TEMP B-TREE/);
});
