// タスクのブランチの名前: 初めの名前・接頭辞の切り替え（二重接頭辞防止）・AI の案・ワークツリーと重ねない
import assert from "node:assert/strict";
import { test } from "vitest";
import { aiTaskBranch, applyTaskBranchPrefix, resolveTaskBranchSuggestion, splitTaskBranch, taskBranchBase, unusedBranch } from "./branches";

test("AI の案は task/0095- のあとに付け、案が同じ番号で始まっていれば重ねない。空なら null", () => {
  assert.equal(taskBranchBase(95), "task/0095");
  assert.equal(taskBranchBase(95, "fix/"), "fix/0095");
  assert.equal(taskBranchBase(95, null), "0095");
  assert.equal(aiTaskBranch(95, "chat-and-task"), "task/0095-chat-and-task");
  assert.equal(aiTaskBranch(95, "0095-chat-and-task"), "task/0095-chat-and-task");
  assert.equal(aiTaskBranch(95, "95-chat"), "task/0095-chat");
  assert.equal(aiTaskBranch(95, "950-plan"), "task/0095-950-plan");
  assert.equal(aiTaskBranch(95, "chat-and-task", null), "0095-chat-and-task");
  assert.equal(aiTaskBranch(95, "0095"), null);
  assert.equal(aiTaskBranch(95, ""), null);
});

test("接頭辞の切り替え: 8 候補↔なしでは右欄を保ち、なしの / 入り手入力から 8 候補を選ぶと先頭 …/ を置き換えて二重接頭辞を防ぐ", () => {
  assert.deepEqual(splitTaskBranch("feature/0116-review"), { prefix: "feature/", suffix: "0116-review" });
  assert.deepEqual(splitTaskBranch("release/0116-review"), { prefix: null, suffix: "release/0116-review" });
  assert.deepEqual(splitTaskBranch("0116-review"), { prefix: null, suffix: "0116-review" });

  assert.deepEqual(applyTaskBranchPrefix("task/", "0116-review", "feature/"), {
    prefix: "feature/",
    suffix: "0116-review",
    branch: "feature/0116-review",
  });
  assert.deepEqual(applyTaskBranchPrefix("feature/", "0116-review", null), {
    prefix: null,
    suffix: "0116-review",
    branch: "0116-review",
  });
  assert.deepEqual(applyTaskBranchPrefix(null, "release/0116-review", "fix/"), {
    prefix: "fix/",
    suffix: "0116-review",
    branch: "fix/0116-review",
  });
  assert.deepEqual(applyTaskBranchPrefix(null, "0116-review", "docs/"), {
    prefix: "docs/",
    suffix: "0116-review",
    branch: "docs/0116-review",
  });
});

test("AI 提案の解決: AI編集不可は指定接頭辞を強制し、AI編集可は 8 候補・候補外・接頭辞なしを反映し番号と文字数・Git 禁止文字を整える", () => {
  // AI編集不可: 指示や回答の接頭辞を無視して指定接頭辞または「なし」を保ち、<4桁番号>-<英語> を維持する
  assert.deepEqual(resolveTaskBranchSuggestion(116, "feature/add-review-target", { prefix: "task/", aiCanEditPrefix: false }), {
    prefix: "task/",
    suffix: "0116-add-review-target",
    branch: "task/0116-add-review-target",
  });
  assert.deepEqual(resolveTaskBranchSuggestion(116, "feature/0116-review-chat", { prefix: null, aiCanEditPrefix: false }), {
    prefix: null,
    suffix: "0116-review-chat",
    branch: "0116-review-chat",
  });

  // AI編集可: 8 候補一致なら左端へ、候補外接頭辞なら「なし」+ 右欄へ、接頭辞なしなら「なし」+ 0116-<slug>
  assert.deepEqual(resolveTaskBranchSuggestion(95, "  `Fix/Add_Branch..Name.lock`  \n説明", { prefix: "task/", aiCanEditPrefix: true }), {
    prefix: "fix/",
    suffix: "0095-add-branch-name-lock",
    branch: "fix/0095-add-branch-name-lock",
  });
  assert.deepEqual(resolveTaskBranchSuggestion(116, "release/v2/0116-chat@{1}", { prefix: "task/", aiCanEditPrefix: true }), {
    prefix: null,
    suffix: "release/v2/0116-chat-1",
    branch: "release/v2/0116-chat-1",
  });
  assert.deepEqual(resolveTaskBranchSuggestion(116, "add--review---target", { prefix: "task/", aiCanEditPrefix: true }), {
    prefix: null,
    suffix: "0116-add-review-target",
    branch: "0116-add-review-target",
  });

  // 40 文字上限の単語切れ目カットと、英語を作れない入力での null
  assert.deepEqual(resolveTaskBranchSuggestion(1, "task/make-the-task-list-and-detail-view-easier-to-read", { prefix: "task/", aiCanEditPrefix: true }), {
    prefix: "task/",
    suffix: "0001-make-the-task-list-and-detail-view",
    branch: "task/0001-make-the-task-list-and-detail-view",
  });
  assert.deepEqual(resolveTaskBranchSuggestion(1, `task/${"a".repeat(50)}`, { prefix: "task/", aiCanEditPrefix: false }), {
    prefix: "task/",
    suffix: `0001-${"a".repeat(40)}`,
    branch: `task/0001-${"a".repeat(40)}`,
  });
  assert.equal(resolveTaskBranchSuggestion(116, "ブランチ", { prefix: "task/", aiCanEditPrefix: true }), null);
  assert.equal(resolveTaskBranchSuggestion(116, "", { prefix: "task/", aiCanEditPrefix: true }), null);
});

test("ワークツリーが使っている名前なら -2・-3 を付ける", () => {
  assert.equal(unusedBranch("task/0095-chat", ["main", null]), "task/0095-chat");
  assert.equal(unusedBranch("task/0095-chat", ["task/0095-chat"]), "task/0095-chat-2");
  assert.equal(unusedBranch("task/0095-chat", ["task/0095-chat", "task/0095-chat-2"]), "task/0095-chat-3");
});
