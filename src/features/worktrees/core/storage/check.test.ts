// ワークツリーを消す前に見せる失うもの（文の組み立て。集め方は routes.worktreeStorage*.test.ts）
import assert from "node:assert/strict";
import { test } from "vitest";
import { worktreeNotes, type CheckedWorktree } from "./check";

const worktree = (branch: string, more: Partial<CheckedWorktree> = {}): CheckedWorktree => ({
  worktree: { path: `/w/${branch}`, root: `/w/${branch}`, branch, head: "abc", main: false, locked: false, prunable: false } as CheckedWorktree["worktree"],
  inner: [],
  leftover: false,
  mark: { branch, tip: "abc", changes: 0, onlyHere: 0 },
  hidden: [],
  size: null,
  tasks: [],
  chats: 0,
  extras: { compose_names: [], db_connections: [], terminals: [] },
  ...more,
});
const texts = (chosen: CheckedWorktree[], devApp = false) => worktreeNotes(chosen, devApp).map((n) => n.text);

test("開発版では、製品版で使っていることがあると注意する。製品版では出さない", () => {
  const text = "製品版の Kickoff で使っていることがあります。";
  assert.deepEqual([texts([worktree("a")], true).includes(text), texts([worktree("a")]).includes(text)], [true, false]);
});

test("外付けのディスクのものは、ゴミ箱に入れると Mac の中へ写す大きさを出す（完全に消すなら写さない）", () => {
  const size = (bytes: number, disk: string | null) => ({ size: { bytes, freeable: null, disk } });
  const found = texts([worktree("a", size(2 * 2 ** 30, "SSD")), worktree("b", size(2 ** 30, "SSD")), worktree("c", size(5 * 2 ** 30, null))]).find((t) => t.startsWith("外付け"));
  assert.match(found ?? "", /約 3(\.0)? GB を写します（完全に消すなら写しません）/);
});

test("数えられなかったものは 0 件とせず、調べられなかったと出す", () => {
  const items = worktreeNotes([worktree("a", { mark: { branch: null, tip: null, changes: null, onlyHere: null } })], false).flatMap((n) => n.items);
  assert.deepEqual(items, ["a: 調べられませんでした", "a: コミットの数を調べられませんでした"]);
});
