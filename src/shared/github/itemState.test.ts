import assert from "node:assert/strict";
import { test } from "vitest";
import { githubItemStateOf, issueStateOf } from "./itemState";

test("issueStateOf: 開いていればそのまま、閉じたものは閉じ方で分け、分からない閉じ方は完了にする", () => {
  assert.equal(issueStateOf("open", "not_planned"), "open");
  assert.equal(issueStateOf("closed", "not_planned"), "not_planned");
  assert.equal(issueStateOf("closed", "duplicate"), "duplicate");
  assert.equal(issueStateOf("closed", "completed"), "completed");
  assert.equal(issueStateOf("closed", null), "completed");
  assert.equal(issueStateOf("closed", "something_new"), "completed");
});

test("githubItemStateOf: issue は閉じ方で名前と色を分ける（やらない・重複は灰、完了は紫）", () => {
  const issue = (state: "open" | "closed", state_reason: string | null) => githubItemStateOf({ kind: "issue", state, state_reason, is_draft: false });
  assert.deepEqual(
    [issue("open", null), issue("closed", "completed"), issue("closed", "not_planned"), issue("closed", "duplicate")].map((s) => [s.label, s.tone]),
    [
      ["開いている", "open"],
      ["完了して閉じた", "done"],
      ["やらないことにして閉じた", "skipped"],
      ["重複として閉じた", "skipped"],
    ],
  );
});

test("githubItemStateOf: PR は下書きを開いているもののうちだけに数え、マージ済み・閉じたは下書きでもその状態", () => {
  const pr = (state: "open" | "closed" | "merged", is_draft: boolean) => githubItemStateOf({ kind: "pr", state, state_reason: null, is_draft });
  assert.deepEqual(
    [pr("open", false), pr("open", true), pr("merged", true), pr("closed", true)].map((s) => [s.key, s.label, s.tone]),
    [
      [{ kind: "pr", state: "open" }, "開いている", "open"],
      [{ kind: "pr", state: "draft" }, "下書き", "draft"],
      [{ kind: "pr", state: "merged" }, "マージ済み", "merged"],
      [{ kind: "pr", state: "closed" }, "閉じた", "closed"],
    ],
  );
});
