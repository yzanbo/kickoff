import assert from "node:assert/strict";
import { test } from "vitest";
import { headShownField } from "./chatGrouping";

test("headShownField: まとまりの見出しが見せる項目は、グループ別はグループ・作業場所別は作業場所・タスク別はタスクで、まとめないときとタスクの状態別にはない", () => {
  assert.equal(headShownField("group"), "group");
  assert.equal(headShownField("worktree"), "worktree");
  assert.equal(headShownField("task"), "task");
  assert.equal(headShownField("none"), null);
  assert.equal(headShownField("taskState"), null);
});
