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

test("AI 提案の解決: 前置き（「Branch name:」など）と太字・バッククォートを外して名前だけを読む（AI編集可・不可の両方）", () => {
  const editable = { prefix: "task/" as const, aiCanEditPrefix: true };
  const fixed = { prefix: "task/" as const, aiCanEditPrefix: false };
  // 同じ行の前置き: 最後の「:」「：」より後ろ（「:」はブランチ名に使えない）
  assert.deepEqual(resolveTaskBranchSuggestion(116, "Branch name: feature/add-x", editable), { prefix: "feature/", suffix: "0116-add-x", branch: "feature/0116-add-x" });
  assert.deepEqual(resolveTaskBranchSuggestion(116, "Branch name: feature/add-x", fixed), { prefix: "task/", suffix: "0116-add-x", branch: "task/0116-add-x" });
  // 「/」のない答えも、AI編集不可で前置きが名前に入らない（task/0116-branch-name-add-x にしない）
  assert.deepEqual(resolveTaskBranchSuggestion(116, "Branch name: add-x", fixed), { prefix: "task/", suffix: "0116-add-x", branch: "task/0116-add-x" });
  assert.deepEqual(resolveTaskBranchSuggestion(116, "ブランチ名：fix/add-x", editable), { prefix: "fix/", suffix: "0116-add-x", branch: "fix/0116-add-x" });
  // 前置きだけの行は飛ばして次の行。太字とバッククォートは外す
  assert.deepEqual(resolveTaskBranchSuggestion(116, "**Branch name:**\n\n`fix/add-x`", editable), { prefix: "fix/", suffix: "0116-add-x", branch: "fix/0116-add-x" });
  assert.deepEqual(resolveTaskBranchSuggestion(116, "**Branch name:**\n**add-x**", fixed), { prefix: "task/", suffix: "0116-add-x", branch: "task/0116-add-x" });
  assert.equal(resolveTaskBranchSuggestion(116, "Branch name:\n", editable), null);
});

test("AI 提案の解決: 文になっている答え（利用上限の知らせ・説明）は名前にしない。空白だけの答えと「.」を含む名前はいまどおり受ける", () => {
  const editable = { prefix: "task/" as const, aiCanEditPrefix: true };
  const fixed = { prefix: "task/" as const, aiCanEditPrefix: false };
  const quota = "\n⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 123h20m40s.\n";
  assert.equal(resolveTaskBranchSuggestion(1, quota, editable), null);
  assert.equal(resolveTaskBranchSuggestion(1, quota, fixed), null);
  assert.equal(resolveTaskBranchSuggestion(1, "Error: rate limited. Try again later", editable), null);
  assert.equal(resolveTaskBranchSuggestion(1, "名前を決められませんでした。", fixed), null);
  assert.equal(resolveTaskBranchSuggestion(1, "Can you tell me more?", editable), null);
  assert.deepEqual(resolveTaskBranchSuggestion(116, "Add review target", editable), { prefix: null, suffix: "0116-add-review-target", branch: "0116-add-review-target" });
  // 「.」の後ろに空白がなければ文の区切りとみなさない（名前の「.」はいまどおり「-」に整える）
  assert.deepEqual(resolveTaskBranchSuggestion(116, "release/v1.2-fix", editable), { prefix: null, suffix: "release/0116-v1-2-fix", branch: "release/0116-v1-2-fix" });
});

test("ワークツリーが使っている名前なら -2・-3 を付ける", () => {
  assert.equal(unusedBranch("task/0095-chat", ["main", null]), "task/0095-chat");
  assert.equal(unusedBranch("task/0095-chat", ["task/0095-chat"]), "task/0095-chat-2");
  assert.equal(unusedBranch("task/0095-chat", ["task/0095-chat", "task/0095-chat-2"]), "task/0095-chat-3");
});
