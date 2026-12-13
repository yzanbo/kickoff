import assert from "node:assert/strict";
import { test } from "vitest";
import { chatSearchExtras } from "./chatPaletteModel";

test("chatSearchExtras: ワークツリーのチャットはブランチ名、グループのチャットはグループ名を手がかりにし、本体のブランチ名は入れない", () => {
  assert.deepEqual(chatSearchExtras({ kind: "worktree", name: "feat/login" }, "直しもの"), ["feat/login", "直しもの"]);
  assert.deepEqual(chatSearchExtras({ kind: "worktree", name: "feat/login" }, undefined), ["feat/login"]);
  // フォルダの消えたワークツリーも、チップに出ているブランチ名で当てる
  assert.deepEqual(chatSearchExtras({ kind: "missing", name: "feat/old" }, undefined), ["feat/old"]);
  assert.deepEqual(chatSearchExtras({ kind: "main", name: "main" }, "調べもの"), ["調べもの"]);
  assert.equal(chatSearchExtras({ kind: "main", name: "main" }, undefined), undefined);
});
