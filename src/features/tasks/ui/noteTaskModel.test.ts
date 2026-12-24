import assert from "node:assert/strict";
import { test } from "vitest";
import { makeCandidateItem, makeTaskBoard, makeTaskSummary } from "@shared/tasks/testing";
import { noteBadgesOf, taskFoldersOf } from "./noteTaskModel";

test("ノートの一覧のバッジ: タスクのフォルダに状態、タスク候補は完了・取消の候補だけ（まだ完了・取消にしていない候補とフォルダの見つからないタスクは出さない）", () => {
  const board = makeTaskBoard({
    tasks: [makeTaskSummary(63, { name: "ツールパネル", state: "implementing" }), makeTaskSummary(2, { state: "done" }), makeTaskSummary(3, { folder_missing: true })],
    candidates: [makeCandidateItem("直下.md"), makeCandidateItem("案/済んだ.md", { state: "done" }), makeCandidateItem("やめた.md", { state: "cancelled" })],
  });
  assert.deepEqual(
    [...noteBadgesOf(board)],
    [
      ["_tasks/0063_ツールパネル", { state: "implementing" }],
      ["_tasks/0002_タスク2", { state: "done" }],
      ["_tasks/_candidates/案/済んだ.md", { state: "done", label: "完了" }],
      ["_tasks/_candidates/やめた.md", { state: "cancelled", label: "取消" }],
    ],
  );
});

test("ノートの一覧のバッジ: 一覧がまだなければ何も出さない", () => {
  assert.equal(noteBadgesOf(undefined).size, 0);
});

test("探し直しの番号 → いまのフォルダ: フォルダが見つからないタスクは入れない", () => {
  const board = makeTaskBoard({ tasks: [makeTaskSummary(63, { name: "ツールパネル" }), makeTaskSummary(3, { folder_missing: true })] });
  assert.deepEqual([...taskFoldersOf(board)], [[63, "0063_ツールパネル"]]);
  assert.equal(taskFoldersOf(undefined).size, 0);
});
