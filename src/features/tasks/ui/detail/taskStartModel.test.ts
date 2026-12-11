import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import { placeChoiceOf, placeOf, startButtonLabel, startChatsOf, startPlanOf, startTitleOf, targetOf, taskBranchName } from "./taskStartModel";

const at = (minute: number) => `2026-12-01T00:${String(minute).padStart(2, "0")}:00Z`;

test("頼む先: 直につないだ・アーカイブしていないチャットを最後に動いた順に並べ、既定はいちばん最近のもの（なければ新しいチャット）", () => {
  const older = makeChat(1, { task: makeChatTask(7), active_at: at(1) });
  const newer = makeChat(2, { task: makeChatTask(7), active_at: at(5) });
  const inherited = makeChat(3, { task: makeChatTask(7, "inherited"), active_at: at(9) });
  const file = makeChat(4, { task: makeChatTask(7, "file"), active_at: at(9) });
  const archived = makeChat(5, { task: makeChatTask(7), active_at: at(9), archived_at: at(9) });
  const chats = startChatsOf([older, inherited, newer, file, archived]);
  assert.deepEqual(
    chats.map((c) => c.id),
    [2, 1],
  );
  assert.equal(targetOf(null, chats), 2);
  assert.equal(targetOf(1, chats), 1);
  assert.equal(targetOf("new", chats), "new");
  // 選んだチャットが外れた（外した・アーカイブした）ら既定へ
  assert.equal(targetOf(9, chats), 2);
  assert.equal(targetOf(null, []), "new");
});

test("作業場所: 選ばせるのは「実行する」で Git の作業場所があるときだけ。既定は新しいワークツリー（ワークツリーにいるチャットはいまのまま）、移せないチャットはいまのままだけ", () => {
  const main = { worktree_path: null };
  const inWorktree = { worktree_path: "/wt/a" };
  assert.equal(placeChoiceOf("research", true, main, null), null);
  assert.equal(placeChoiceOf("continue", true, main, null), null);
  assert.equal(placeChoiceOf("review", true, main, null), null);
  assert.equal(placeChoiceOf("execute", false, null, null), null);
  assert.deepEqual(placeChoiceOf("execute", true, null, null), { initial: "new_worktree", blocked: null });
  assert.deepEqual(placeChoiceOf("execute", true, main, null), { initial: "new_worktree", blocked: null });
  assert.deepEqual(placeChoiceOf("execute", true, inWorktree, null), { initial: "current", blocked: null });
  const busy = placeChoiceOf("execute", true, main, "作業中は作業場所を変えられません");
  assert.deepEqual(busy, { initial: "current", blocked: "作業中は作業場所を変えられません" });

  assert.equal(placeOf("new_worktree", null), "current");
  assert.equal(placeOf("new_worktree", busy), "current");
  assert.equal(placeOf(null, { initial: "new_worktree", blocked: null }), "new_worktree");
  assert.equal(placeOf("current", { initial: "new_worktree", blocked: null }), "current");
});

test("ブランチの初めの名前は番号入りで、ワークツリーが使っていれば後ろに番号を足す", () => {
  assert.equal(taskBranchName(63, ["main", null]), "task/0063");
  assert.equal(taskBranchName(63, ["main", "task/0063"]), "task/0063-2");
  assert.equal(taskBranchName(63, ["task/0063", "task/0063-2"]), "task/0063-3");
  assert.equal(taskBranchName(12345, []), "task/12345");
});

test("始める手順: 新しいチャット・いまあるチャット（新しいワークツリーへ移すならブランチ）。頼む文・ブランチが空なら始められない", () => {
  assert.deepEqual(startPlanOf("new", "current", "task/0001", "  調べて  "), { kind: "new_chat", text: "調べて", branch: null });
  assert.deepEqual(startPlanOf("new", "new_worktree", " task/0001 ", "実行して"), { kind: "new_chat", text: "実行して", branch: "task/0001" });
  assert.deepEqual(startPlanOf(3, "new_worktree", "task/0001", "実行して"), { kind: "existing", chatId: 3, text: "実行して", branch: "task/0001" });
  assert.deepEqual(startPlanOf(3, "current", "", "続けて"), { kind: "existing", chatId: 3, text: "続けて", branch: null });
  assert.equal(startPlanOf(3, "current", "task/0001", "   "), null);
  assert.equal(startPlanOf("new", "new_worktree", "  ", "実行して"), null);
  assert.equal(startButtonLabel(false), "始める");
  assert.equal(startButtonLabel(true), "送信待ちに入れる");
});

test("見出し: レビューは「タスクのレビューを頼む」・レビュー中は「タスクのレビューを続ける」・ほかはボタンの名前から", () => {
  assert.equal(startTitleOf("ready", "実行する"), "タスクを実行する");
  assert.equal(startTitleOf("review_waiting", "レビューを頼む"), "タスクのレビューを頼む");
  assert.equal(startTitleOf("reviewing", "続ける"), "タスクのレビューを続ける");
});
