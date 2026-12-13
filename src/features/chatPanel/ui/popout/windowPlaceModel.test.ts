import assert from "node:assert/strict";
import { test } from "vitest";
import { chatPlace, shownTabPlace } from "./windowPlaceModel";

test("chatPlace: そのチャットとプロジェクトと作業場所（本体は null）。知らないチャットは宣言しない", () => {
  assert.deepEqual(chatPlace({ id: 4, project_id: 3, worktree_path: "/repo-wt" }), { projectId: 3, worktree: "/repo-wt", chatId: 4 });
  assert.deepEqual(chatPlace({ id: 4, project_id: 3, worktree_path: null }), { projectId: 3, worktree: null, chatId: 4 });
  assert.equal(chatPlace(undefined), null);
});

test("shownTabPlace: 前に出ているタブのチャット・新しいチャットの作成先。チャットをまだ知らなければタブのプロジェクト、ほかのタブは開いたときのプロジェクト", () => {
  const chatTab = { kind: "chat" as const, key: "chat-9", id: 9, projectId: 5 };
  const newTab = { kind: "new" as const, key: "new-1" };
  const none = { chat: undefined, draft: undefined };
  // チャット: そのチャットの作業場所（ほかのプロジェクトのチャットのタブも入る）
  assert.deepEqual(shownTabPlace(chatTab, { ...none, chat: { id: 9, project_id: 5, worktree_path: "/wt" } }, 1), { projectId: 5, worktree: "/wt", chatId: 9 });
  // 一覧が届く前: タブのチャットとプロジェクト（作業場所はツールパネルのもの = 省く）
  assert.deepEqual(shownTabPlace(chatTab, none, 1), { projectId: 5, chatId: 9 });
  // 送る前の新しいチャット: 作成先と始める作業場所（なければ本体）
  assert.deepEqual(shownTabPlace(newTab, { ...none, draft: { projectId: 7, worktree: "/wt7" } }, 1), { projectId: 7, worktree: "/wt7" });
  assert.deepEqual(shownTabPlace(newTab, { ...none, draft: { projectId: 7 } }, 1), { projectId: 7, worktree: null });
  // 下書きが分からない・タブがない: 開いたときのプロジェクト
  assert.deepEqual(shownTabPlace(newTab, none, 1), { projectId: 1 });
  assert.deepEqual(shownTabPlace(undefined, none, 1), { projectId: 1 });
});
