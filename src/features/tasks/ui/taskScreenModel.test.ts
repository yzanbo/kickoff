import assert from "node:assert/strict";
import { test } from "vitest";
import { pressTab, screenOf, type TaskScreenState } from "./taskScreenModel";

const at = (open: number, tab: TaskScreenState["tab"], query = ""): TaskScreenState => ({ open, tab, query });

test("screenOf: 1 件が開いていて「タスク」なら 1 件（検索の文が残っていても）。候補を見ている間は、1 件が開いていても候補か検索", () => {
  assert.equal(screenOf(at(0, "tasks")), "tasks");
  assert.equal(screenOf(at(0, "candidates")), "candidates");
  assert.equal(screenOf(at(18, "tasks")), "detail");
  assert.equal(screenOf(at(18, "tasks", "並び")), "detail");
  assert.equal(screenOf(at(18, "candidates")), "candidates");
  assert.equal(screenOf(at(18, "candidates", "並び")), "search");
  assert.equal(screenOf(at(0, "tasks", "並び")), "search");
  // 空白だけの文は、検索していないのと同じ
  assert.equal(screenOf(at(0, "tasks", "  ")), "tasks");
});

test("pressTab: 1 件を見ているときの「タスク」は一覧へ。候補を開いて「タスク」へ戻ると、見ていた 1 件に戻る", () => {
  const candidates = pressTab(at(18, "tasks"), "candidates");
  assert.deepEqual(candidates, at(18, "candidates"));
  assert.deepEqual(pressTab(candidates, "tasks"), at(18, "tasks"));
  assert.deepEqual(pressTab(at(18, "tasks"), "tasks"), at(0, "tasks"));
  assert.deepEqual(pressTab(at(0, "tasks"), "tasks"), at(0, "tasks"));
});

test("pressTab: 検索の間に押すと、検索をやめてそのタブを開く（見ていた 1 件があれば「タスク」はそこへ戻る）", () => {
  assert.deepEqual(pressTab(at(0, "tasks", "並び"), "tasks"), at(0, "tasks"));
  assert.deepEqual(pressTab(at(0, "tasks", "並び"), "candidates"), at(0, "candidates"));
  assert.deepEqual(pressTab(at(18, "candidates", "並び"), "tasks"), at(18, "tasks"));
});
