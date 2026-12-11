// 1 回だけ聞く頼みの答えの整え方（ブランチの名前）
import assert from "node:assert/strict";
import { test } from "vitest";
import { cleanBranchSlug } from "./askPrompts";

test("ブランチの名前: 1 行目を小文字・英数字とハイフンにし、頭の「xxx/」と両端・続いたハイフンを外す。作れなければ空", () => {
  assert.equal(cleanBranchSlug("chat-and-task"), "chat-and-task");
  assert.equal(cleanBranchSlug("  `Chat And Task`  \n説明"), "chat-and-task");
  assert.equal(cleanBranchSlug("feature/Add_Branch..Name.lock"), "add-branch-name-lock");
  assert.equal(cleanBranchSlug("task/0095-new chat@{1}"), "0095-new-chat-1");
  assert.equal(cleanBranchSlug("--a---b--"), "a-b");
  assert.equal(cleanBranchSlug("ブランチ"), "");
  assert.equal(cleanBranchSlug(""), "");
});

test("ブランチの名前: 40 文字を超えたら単語の切れ目で切る（切れ目がなければ 40 文字で）", () => {
  assert.equal(cleanBranchSlug("make-the-task-list-and-detail-view-easier-to-read"), "make-the-task-list-and-detail-view");
  assert.equal(cleanBranchSlug("a".repeat(50)), "a".repeat(40));
});
