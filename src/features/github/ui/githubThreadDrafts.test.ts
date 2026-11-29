import assert from "node:assert/strict";
import { test } from "vitest";
import { staleThreadKeys, THREADS_PAGE, threadDraftKey } from "./githubThreadDrafts";

test("staleThreadKeys: その PR の、読んだ一覧にないスレッドの書きかけだけ。一覧が上限まであれば消さない", () => {
  const keys = [threadDraftKey(1, 5, "a"), threadDraftKey(1, 5, "gone"), threadDraftKey(1, 6, "gone"), "1:issue:5:comment"];
  assert.deepEqual(staleThreadKeys(keys, 1, 5, ["a"]), [threadDraftKey(1, 5, "gone")]);
  const full = Array.from({ length: THREADS_PAGE }, (_, i) => `t${i}`);
  assert.deepEqual(staleThreadKeys(keys, 1, 5, full), []);
});
