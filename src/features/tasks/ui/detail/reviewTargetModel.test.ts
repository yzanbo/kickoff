import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat, makeChatTask } from "@shared/chat/testing";
import type { GitWorktree } from "@shared/foundation/workplace";
import type { ImplWorkplaceResolution } from "@shared/tasks/workplace";
import { chatWorkplaceLabel, reviewChatCandidatesOf, reviewNewChatWorkplaceOf, reviewTargetOf } from "./reviewTargetModel";

const at = (minute: number) => `2026-12-01T00:${String(minute).padStart(2, "0")}:00Z`;

const worktree = (path: string, branch: string | null = "task/0116-review"): GitWorktree => ({
  path,
  root: path,
  branch,
  head: "abc",
  main: false,
  locked: false,
  prunable: false,
  folder_missing: false,
});

test("reviewChatCandidatesOf: 直結と直結由来の子・孫を byActive 順で返し、アーカイブ・別タスク・file とその子孫を除外する", () => {
  const impl: ImplWorkplaceResolution = { kind: "worktree", worktree_path: "/wt/impl", branch: "task/0116-review", recorded: true };
  const direct = makeChat(1, { worktree_path: "/wt/impl", task: makeChatTask(116, "direct"), active_at: at(10) });
  const childSame = makeChat(2, { parent_chat_id: 1, worktree_path: "/wt/impl", task: makeChatTask(116, "inherited"), active_at: at(30) });
  const grandChildOther = makeChat(3, { parent_chat_id: 2, worktree_path: null, task: makeChatTask(116, "inherited"), active_at: at(25) });
  const archivedDirect = makeChat(4, { worktree_path: "/wt/impl", archived_at: at(40), task: makeChatTask(116, "direct"), active_at: at(40) });
  // アーカイブ済み直結親を引き継いだ生きた子チャットは候補に含める
  const childOfArchivedDirect = makeChat(5, { parent_chat_id: 4, worktree_path: "/wt/impl", task: makeChatTask(116, "inherited"), active_at: at(20) });

  // 除外対象: file チャットとその子・孫、アーカイブ済み、別タスク
  const fileChat = makeChat(6, { note_path: "タスク/0116/spec.md", worktree_path: "/wt/impl", task: makeChatTask(116, "file"), active_at: at(50) });
  const fileChild = makeChat(7, { parent_chat_id: 6, worktree_path: "/wt/impl", task: makeChatTask(116, "inherited"), active_at: at(51) });
  const fileGrandChild = makeChat(8, { parent_chat_id: 7, worktree_path: "/wt/impl", task: makeChatTask(116, "inherited"), active_at: at(52) });
  const otherTask = makeChat(9, { worktree_path: "/wt/impl", task: makeChatTask(999, "direct"), active_at: at(60) });
  const archivedChild = makeChat(10, { parent_chat_id: 1, worktree_path: "/wt/impl", archived_at: at(61), task: makeChatTask(116, "inherited"), active_at: at(61) });

  const candidates = reviewChatCandidatesOf(
    [direct, childSame, grandChildOther, archivedDirect, childOfArchivedDirect, fileChat, fileChild, fileGrandChild, otherTask, archivedChild],
    116,
    impl,
    [worktree("/wt/impl")],
  );

  assert.deepEqual(
    candidates.map((c) => ({ id: c.chat.id, wp: c.workplaceLabel, disabled: c.disabled, reason: c.disabledReason })),
    [
      { id: 2, wp: "impl · task/0116-review", disabled: false, reason: null },
      { id: 3, wp: "本体", disabled: true, reason: "実装した作業場所と異なるため選べません" },
      { id: 5, wp: "impl · task/0116-review", disabled: false, reason: null },
      { id: 1, wp: "impl · task/0116-review", disabled: false, reason: null },
    ],
  );
});

test("reviewTargetOf: 実装場所が一致する候補の先頭（byActive 最上位）を選び、なければ新しいチャットにする", () => {
  const impl: ImplWorkplaceResolution = { kind: "worktree", worktree_path: "/wt/impl", branch: "task/0116-review", recorded: true };
  const parentDirect = makeChat(10, { worktree_path: "/wt/impl", archived_at: at(5), task: makeChatTask(116, "direct"), active_at: at(5) });
  const mismatch = makeChat(1, { parent_chat_id: 10, worktree_path: null, task: makeChatTask(116, "inherited"), active_at: at(50) });
  const match = makeChat(2, { parent_chat_id: 10, worktree_path: "/wt/impl", task: makeChatTask(116, "inherited"), active_at: at(20) });
  // 親を辿れない孤立した inherited は安全側で候補に含めない
  const orphan = makeChat(3, { parent_chat_id: 999, worktree_path: "/wt/impl", task: makeChatTask(116, "inherited"), active_at: at(60) });

  const candidates = reviewChatCandidatesOf([parentDirect, mismatch, match, orphan], 116, impl, [worktree("/wt/impl")]);
  assert.deepEqual(candidates.map((c) => c.chat.id), [1, 2]);
  // 不一致チャットが最新でも、選べる候補の中から選ぶ
  assert.equal(reviewTargetOf(null, candidates), 2);
  // 選べないチャットを指定しても選べる先頭へ戻る
  assert.equal(reviewTargetOf(1, candidates), 2);
  assert.equal(reviewTargetOf("new", candidates), "new");

  // 選べるチャットが 1 件もなければ "new"
  const onlyMismatch = reviewChatCandidatesOf([parentDirect, mismatch], 116, impl, [worktree("/wt/impl")]);
  assert.equal(reviewTargetOf(null, onlyMismatch), "new");
});

test("reviewNewChatWorkplaceOf & chatWorkplaceLabel: unavailable 理由・本体・ワークツリー表示を解決する", () => {
  assert.equal(chatWorkplaceLabel({ worktree_path: null, branch: null }, undefined), "本体");
  assert.equal(chatWorkplaceLabel({ worktree_path: "/wt/impl", branch: "feat/x" }, undefined), "impl · feat/x");

  assert.deepEqual(reviewNewChatWorkplaceOf({ kind: "main", recorded: true }, undefined), {
    canStart: true,
    worktreePath: null,
    label: "本体",
    unavailableReason: null,
  });
  assert.deepEqual(reviewNewChatWorkplaceOf({ kind: "worktree", worktree_path: "/wt/impl", branch: "task/0116", recorded: true }, [worktree("/wt/impl", "task/0116-b")]), {
    canStart: true,
    worktreePath: "/wt/impl",
    label: "impl · task/0116-b",
    unavailableReason: null,
  });
  const unavail = reviewNewChatWorkplaceOf({ kind: "unavailable", reason: "finished", worktree_path: null, recorded: false }, undefined);
  assert.equal(unavail.canStart, false);
  assert.match(unavail.unavailableReason ?? "", /片付け済み/);
});
