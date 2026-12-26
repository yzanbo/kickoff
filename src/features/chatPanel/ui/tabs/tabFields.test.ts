import { test } from "vitest";
import assert from "node:assert/strict";
import { groupedTabField, TAB_GROUPINGS, TASK_LABEL_FIELD, tabFieldShown, toggleTabField, type TabField } from "./tabFields";

test("groupedTabField: グループ別はグループ・作業場所別は作業場所を隠し、まとめない・タスク別のときは隠さない", () => {
  assert.equal(groupedTabField("group"), "group");
  assert.equal(groupedTabField("worktree"), "worktree");
  assert.equal(groupedTabField("none"), null);
  // タスクの番号と状態は、タスクのまとまりの中のタブだけで隠す（固定などほかのまとまりのタブには出す）
  assert.equal(groupedTabField("task"), null);
});

test("tabFieldShown: 選んだ項目を出し、まとめ方の項目は選んでいても出さない。別のまとめ方では選んだとおりに出す", () => {
  assert.equal(tabFieldShown("group", [], "none"), true);
  assert.equal(tabFieldShown("group", [], "group"), false);
  assert.equal(tabFieldShown("group", [], "worktree"), true);
  assert.equal(tabFieldShown("worktree", [], "worktree"), false);
  assert.equal(tabFieldShown("worktree", [], "group"), true);
  assert.equal(tabFieldShown("group", [], "task"), true);
  // タブの列は名前の番号と状態も同じ show で聞く（タスク別でも、まとまりで分けずには隠さない）
  assert.equal(tabFieldShown(TASK_LABEL_FIELD as TabField, [], "task"), true);
  // 隠した項目は、どのまとめ方でも出さない
  assert.equal(tabFieldShown("state", ["state"], "none"), false);
  assert.equal(tabFieldShown("worktree", ["worktree"], "group"), false);
  // 知らない名前は見ない
  assert.equal(tabFieldShown("pin", ["unknown"], "none"), true);
});

test("toggleTabField: 出す・隠すを入れ替え、項目の一覧の順にそろえる", () => {
  assert.deepEqual(toggleTabField([], "worktree"), ["worktree"]);
  assert.deepEqual(toggleTabField(["worktree"], "state"), ["state", "worktree"]);
  assert.deepEqual(toggleTabField(["state", "worktree"], "state"), ["worktree"]);
});

test("TAB_GROUPINGS: タブのまとめ方には「タスク別」が残り、「タスクの状態別」はサイドバーだけ", () => {
  assert.deepEqual([...TAB_GROUPINGS], ["none", "group", "worktree", "task"]);
});
