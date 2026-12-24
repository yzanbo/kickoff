import assert from "node:assert/strict";
import { test } from "vitest";
import { MERGE_PROBLEMS, mergeProblemsOf, type MergeFacts } from "./mergeProblems";

const clean: MergeFacts = { draft: false, conflict: false, ciFailed: false, ciPending: false, reviewDecision: null };

test("mergeProblemsOf: 止めているものがなければ空（承認済みも）、あれば決まった並びで全部", () => {
  assert.deepEqual(mergeProblemsOf(clean), []);
  assert.deepEqual(mergeProblemsOf({ ...clean, reviewDecision: "approved" }), []);
  const all = mergeProblemsOf({ draft: true, conflict: true, ciFailed: true, ciPending: true, reviewDecision: "changes_requested" });
  assert.deepEqual(all, MERGE_PROBLEMS.filter((p) => p !== "review_required"));
  assert.deepEqual(mergeProblemsOf({ ...clean, ciPending: true, reviewDecision: "review_required" }), ["ci_pending", "review_required"]);
});
