import assert from "node:assert/strict";
import { test } from "vitest";
import type { GitRefs } from "@shared/git/types";
import { commitBranches, commitInfoText, commitOpBlocked, containsText, isCurrentTip, mergeBlocked, OPERATION_BLOCKED, shortHash } from "./commitMenuModel";

const branch = (name: string, hash: string, extra: Partial<GitRefs["branches"][number]> = {}): GitRefs["branches"][number] => ({
  name,
  hash,
  current: false,
  upstream: null,
  ahead: 0,
  behind: 0,
  worktree: null,
  ...extra,
});
const refs: GitRefs = {
  branches: [branch("main", "aaa", { current: true, worktree: "/repo" }), branch("topic", "aaa", { worktree: "/wt" }), branch("free", "aaa"), branch("other", "bbb")],
  remotes: [],
  tags: [],
  stashes: [],
};

test("そのコミットを指すブランチ: いまのブランチ・ほかの作業場所で取り出しているものは押せない理由つき", () => {
  assert.deepEqual(commitBranches({ hash: "aaa" }, refs), [
    { name: "main", blocked: "いまのブランチです" },
    { name: "topic", blocked: "「/wt」で取り出しています" },
    { name: "free", blocked: null },
  ]);
  assert.deepEqual(commitBranches({ hash: "ccc" }, refs), []);
  assert.deepEqual(commitBranches({ hash: "aaa" }, undefined), []);
});

test("押せない理由: マージ・リベースはブランチから外れている・途中の操作、チェリーピックなどは途中の操作だけ", () => {
  assert.equal(mergeBlocked({ current: "main", operation: null, refs }), null);
  assert.match(mergeBlocked({ current: null, operation: null, refs }) ?? "", /ブランチから外れています/);
  assert.equal(mergeBlocked({ current: "main", operation: "merge", refs }), OPERATION_BLOCKED);
  assert.equal(commitOpBlocked({ current: null, operation: null, refs }), null);
  assert.equal(commitOpBlocked({ current: "main", operation: "cherry-pick", refs }), OPERATION_BLOCKED);
});

test("コピーする文: 短い番号と情報（SHA・作者・日時・件名を 1 行ずつ）", () => {
  assert.equal(shortHash("0123456789abcdef"), "0123456");
  assert.equal(
    commitInfoText({ hash: "0123456789abcdef", author: "山田", email: "y@example.com", date: "2026-12-04T09:00:00+09:00", subject: "直す" }),
    "SHA: 0123456789abcdef\n作者: 山田 <y@example.com>\n日時: 2026-12-04T09:00:00+09:00\n件名: 直す",
  );
});

test("含まれているブランチ・タグの文: ある種類だけ見出しと数、どこにもなければその旨", () => {
  assert.equal(containsText({ branches: ["main", "topic"], remotes: [], tags: ["v1"] }), "ブランチ（2）\n・main\n・topic\n\nタグ（1）\n・v1");
  assert.match(containsText({ branches: [], remotes: [], tags: [] }), /どのブランチ・タグにも含まれていません/);
});

test("メッセージを書き直せるのは、いまのブランチの最新のコミットだけ（ブランチから外れているときは出さない）", () => {
  assert.equal(isCurrentTip({ hash: "aaa" }, { current: "main", operation: null, refs }), true);
  assert.equal(isCurrentTip({ hash: "bbb" }, { current: "main", operation: null, refs }), false);
  assert.equal(isCurrentTip({ hash: "aaa" }, { current: null, operation: null, refs }), false);
  assert.equal(isCurrentTip({ hash: "aaa" }, { current: "main", operation: null, refs: undefined }), false);
});
