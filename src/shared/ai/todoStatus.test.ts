import assert from "node:assert/strict";
import { test } from "vitest";
import { parseChecklistTodos, TODO_STATUSES, TODO_STATUS_LABELS, todoStatusOf } from "./todoStatus";

test("共通の 5 つの状態と表示名を持ち、各 AI の別名を読み替える", () => {
  assert.deepEqual(TODO_STATUSES, ["pending", "in_progress", "completed", "failed", "cancelled"]);
  assert.deepEqual(
    TODO_STATUSES.map((s) => TODO_STATUS_LABELS[s]),
    ["未着手", "作業中", "完了", "できなかった", "取りやめ"],
  );
  assert.equal(TODO_STATUS_LABELS.deleted, "削除");

  assert.equal(todoStatusOf("pending"), "pending");
  assert.equal(todoStatusOf("in_progress"), "in_progress");
  assert.equal(todoStatusOf("inProgress"), "in_progress");
  assert.equal(todoStatusOf("completed"), "completed");
  assert.equal(todoStatusOf("done"), "completed");
  assert.equal(todoStatusOf("failed"), "failed");
  assert.equal(todoStatusOf("blocked"), "failed");
  assert.equal(todoStatusOf("cancelled"), "cancelled");
  assert.equal(todoStatusOf("skipped"), "cancelled");

  assert.equal(todoStatusOf("unknown"), "pending");
  assert.equal(todoStatusOf(null), "pending");
  assert.equal(todoStatusOf(123), "pending");
  assert.equal(todoStatusOf("toString"), "pending");
});

test("parseChecklistTodos: Markdown チェックリストの [x]/[X] を完了、他を未着手として読む", () => {
  const md = [
    "# 計画",
    "- [x] 済んだ項目",
    "* [X] 大文字も完了",
    "  + [ ] 未着手の項目",
    "1. [-] ハイフンも未着手",
    "2) [~] チルダも未着手",
    "- [/] スラッシュも未着手",
    "- [ ]   ",
    "ただの文",
  ].join("\n");
  assert.deepEqual(parseChecklistTodos(md), [
    { content: "済んだ項目", status: "completed" },
    { content: "大文字も完了", status: "completed" },
    { content: "未着手の項目", status: "pending" },
    { content: "ハイフンも未着手", status: "pending" },
    { content: "チルダも未着手", status: "pending" },
    { content: "スラッシュも未着手", status: "pending" },
  ]);
});
