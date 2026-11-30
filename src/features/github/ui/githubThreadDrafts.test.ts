import assert from "node:assert/strict";
import { test } from "vitest";
import { isStaleThreadKey, THREADS_PAGE, threadDraftKey } from "./githubThreadDrafts";

test("isStaleThreadKey: その PR の、読んだ一覧にないスレッドの書きかけだけ。一覧が上限まであれば消さない", () => {
  const keys = [threadDraftKey(1, 5, "a"), threadDraftKey(1, 5, "gone"), threadDraftKey(1, 6, "gone"), "1:issue:5:comment"];
  assert.deepEqual(keys.filter((key) => isStaleThreadKey(key, 1, 5, new Set(["a"]))), [threadDraftKey(1, 5, "gone")]);
  const full = new Set(Array.from({ length: THREADS_PAGE }, (_, i) => `t${i}`));
  assert.deepEqual(keys.filter((key) => isStaleThreadKey(key, 1, 5, full)), []);
});
