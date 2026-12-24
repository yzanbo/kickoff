import assert from "node:assert/strict";
import { test } from "vitest";
import { makeChat } from "@shared/chat/testing";
import { kanbanChats } from "./useKanbanChats";
import { shownWorktree } from "./worktreeFilter";

const choices = [{ path: "/wt/a" }, { path: "/wt/b" }];

test("shownWorktree: 選ばなければすべて。本体・候補にあるワークツリーは、選んだまま", () => {
  assert.equal(shownWorktree(undefined, choices), "all");
  assert.equal(shownWorktree("all", choices), "all");
  assert.equal(shownWorktree("", choices), "");
  assert.equal(shownWorktree("/wt/b", choices), "/wt/b");
});

test("shownWorktree: 候補にないワークツリーは「すべて」とみなし（候補がなく選択欄も出ないときも）、候補に戻ればまた効く", () => {
  assert.equal(shownWorktree("/wt/a", [{ path: "/wt/b" }]), "all");
  assert.equal(shownWorktree("/wt/a", []), "all");
  assert.equal(shownWorktree("/wt/a", choices), "/wt/a");
});

test("ワークツリーを片付けても、そのワークツリーで絞っていたボードにチャットが出る", () => {
  const chats = [makeChat(1), makeChat(2)];
  const worktree = shownWorktree("/wt/a", []);
  assert.deepEqual(kanbanChats(chats, { archive: "active", worktree, matches: () => true }).map((c) => c.id), [1, 2]);
});
