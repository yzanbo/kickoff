import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { kanbanChats } from "./useKanbanChats";
import { pickWorktree, shownWorktree } from "./worktreeFilter";

const choices = [{ path: "/wt/a" }, { path: "/wt/b" }];

test("shownWorktree: 選ばなければすべて。本体・候補にあるワークツリーは、選んだまま", () => {
  assert.equal(shownWorktree({}, 1, choices), "all");
  assert.equal(shownWorktree(pickWorktree({}, 1, "all"), 1, choices), "all");
  assert.equal(shownWorktree(pickWorktree({}, 1, ""), 1, choices), "");
  assert.equal(shownWorktree(pickWorktree({}, 1, "/wt/b"), 1, choices), "/wt/b");
});

test("選びはボードごと: 別のプロジェクト・全プロジェクトのボードには残らず、戻れば元の選びのまま", () => {
  const picks = pickWorktree({}, 1, "/wt/a");
  assert.deepEqual([shownWorktree(picks, 2, choices), shownWorktree(picks, undefined, choices)], ["all", "all"]);
  const both = pickWorktree(picks, undefined, "/wt/b");
  assert.deepEqual([shownWorktree(both, 1, choices), shownWorktree(both, undefined, choices)], ["/wt/a", "/wt/b"]);
});

test("shownWorktree: 候補にないワークツリーは「すべて」とみなし（候補がなく選択欄も出ないときも）、候補に戻ればまた効く", () => {
  const picks = pickWorktree({}, 1, "/wt/a");
  assert.equal(shownWorktree(picks, 1, [{ path: "/wt/b" }]), "all");
  assert.equal(shownWorktree(picks, 1, []), "all");
  assert.equal(shownWorktree(picks, 1, choices), "/wt/a");
});

test("ワークツリーを片付けても、そのワークツリーで絞っていたボードにチャットが出る", () => {
  const chats = [makeChat(1), makeChat(2)];
  const worktree = shownWorktree(pickWorktree({}, 1, "/wt/a"), 1, []);
  assert.deepEqual(kanbanChats(chats, { archive: "active", worktree, matches: () => true }).map((c) => c.id), [1, 2]);
});
