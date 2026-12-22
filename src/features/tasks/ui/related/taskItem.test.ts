import assert from "node:assert/strict";
import { test } from "vitest";
import { taskItemOf } from "./taskItem";

test("taskItemOf: 同じプロジェクトのノート・コード・PR・CI・ブラウザを受ける（作業場所・行・ジョブも運ぶ）", () => {
  assert.deepEqual(taskItemOf({ kind: "note", projectId: 1, path: "a.md" }, 1), { kind: "note", area: "notes", path: "a.md" });
  assert.deepEqual(taskItemOf({ kind: "file", projectId: 1, path: "src/a.ts" }, 1), { kind: "file", worktree: null, path: "src/a.ts" });
  assert.deepEqual(taskItemOf({ kind: "file", projectId: 1, path: "src/a.ts", worktree: "/wt", line: 3 }, 1), { kind: "file", worktree: "/wt", path: "src/a.ts", line: 3 });
  assert.deepEqual(taskItemOf({ kind: "githubItem", projectId: 1, itemKind: "pr", number: 97 }, 1), { kind: "githubItem", itemKind: "pr", number: 97 });
  assert.deepEqual(taskItemOf({ kind: "ciRun", projectId: 1, runId: 5, jobId: 6 }, 1), { kind: "ciRun", runId: 5, jobId: 6 });
  assert.deepEqual(taskItemOf({ kind: "browser", projectId: 1, url: "https://example.com/" }, 1), { kind: "browser", url: "https://example.com/" });
});

test("taskItemOf: 共通のノートも受け、どのプロジェクトのものかを運ぶ。ノートのほかと、ふつうのプロジェクトのノートは受けない", () => {
  const isCommon = (id: number) => id === 9;
  assert.deepEqual(taskItemOf({ kind: "note", projectId: 9, path: "a.md" }, 1, isCommon), { kind: "note", area: "notes", path: "a.md", common: 9 });
  assert.equal(taskItemOf({ kind: "file", projectId: 9, path: "a.ts" }, 1, isCommon), null);
  assert.equal(taskItemOf({ kind: "note", projectId: 2, path: "a.md" }, 1, isCommon), null);
});

test("taskItemOf: ほかのプロジェクトのもの・置き場所を名指ししたノート・チャットは受けない", () => {
  assert.equal(taskItemOf({ kind: "file", projectId: 2, path: "src/a.ts" }, 1), null);
  assert.equal(taskItemOf({ kind: "note", projectId: 1, path: "a.md", place: "window" }, 1), null);
  assert.equal(taskItemOf({ kind: "chat", projectId: 1, chatId: 1 }, 1), null);
});
