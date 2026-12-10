import assert from "node:assert/strict";
import { test } from "vitest";
import { makeInboxItem, makeTaskBoard, makeTaskSummary } from "@shared/tasks/testing";
import { noteBadgesOf, taskFoldersOf } from "./noteTaskModel";

test("ノートの一覧のバッジ: タスクのフォルダに状態、受け箱は済・取消の候補だけ（受け箱にある候補とフォルダの見つからないタスクは出さない）", () => {
  const board = makeTaskBoard({
    tasks: [makeTaskSummary(63, { name: "ツールパネル", state: "running" }), makeTaskSummary(2, { state: "done" }), makeTaskSummary(3, { folder_missing: true })],
    inbox: [makeInboxItem("直下.md"), makeInboxItem("案/済んだ.md", { state: "done" }), makeInboxItem("やめた.md", { state: "cancelled" })],
  });
  assert.deepEqual(
    [...noteBadgesOf(board)],
    [
      ["タスク/0063_ツールパネル", { state: "running" }],
      ["タスク/0002_タスク2", { state: "done" }],
      ["タスク/受け箱/案/済んだ.md", { state: "done", label: "済" }],
      ["タスク/受け箱/やめた.md", { state: "cancelled", label: "取消" }],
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
