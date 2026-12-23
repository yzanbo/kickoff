import assert from "node:assert/strict";
import { test } from "vitest";
import { makeWorktree } from "@shared/foundation/testing/data";
import { liveStateOf, shownWorktreeOf } from "./useLiveWorktree";

const at = { projectId: 1, worktree: "/wt" };

test("一覧にある作業場所はそのまま、本当にないと分かったら本体。確かめられなければ選んだまま", () => {
  assert.equal(shownWorktreeOf(at, "listed", null), "/wt");
  assert.equal(shownWorktreeOf(at, "gone", at), null);
  assert.equal(shownWorktreeOf(at, "unknown", { projectId: 1, worktree: null }), "/wt");
});

test("確かめている間: 初めてなら描かず、見せていたものがあればそのまま見せる。ほかのプロジェクトで見せていたものは使わない", () => {
  assert.equal(shownWorktreeOf(at, "checking", null), undefined);
  assert.equal(shownWorktreeOf(at, "checking", at), "/wt");
  assert.equal(shownWorktreeOf(at, "checking", { projectId: 1, worktree: null }), null);
  assert.equal(shownWorktreeOf(at, "checking", { projectId: 2, worktree: null }), undefined);
});

test("手元の一覧にない作業場所: 取り直してもなければ「ない」。取り直せなければ決めず、次に届いた一覧で決める", () => {
  const list = [makeWorktree("/repo", { main: true })];
  assert.equal(liveStateOf(null, list, null), "listed");
  assert.equal(liveStateOf("/wt", undefined, null), "listed", "一覧を読む前は決めない");
  assert.equal(liveStateOf("/wt", list, null), "checking");
  assert.equal(liveStateOf("/wt", list, { worktree: "/other", answer: "gone", list }), "checking", "ほかの作業場所の答えは使わない");
  assert.equal(liveStateOf("/wt", list, { worktree: "/wt", answer: "gone", list }), "gone");
  const failed = { worktree: "/wt", answer: "unknown", list } as const;
  assert.equal(liveStateOf("/wt", list, failed), "unknown");
  assert.equal(liveStateOf("/wt", [...list], failed), "gone");
  assert.equal(liveStateOf("/wt", [...list, makeWorktree("/wt")], failed), "listed");
});
