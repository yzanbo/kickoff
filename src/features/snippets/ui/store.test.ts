import assert from "node:assert/strict";
import { test } from "vitest";
import { makeSnippet } from "@shared/snippets/testing";
import { projectScope } from "@shared/snippets/snippets";
import { reduceSnippets } from "./store";
import { reduceBy } from "@/foundation/ui/store";

test("reduceSnippets: 作った・変えたものは並び順の位置へ、消したものは外す。プロジェクトを消しても（ゴミ箱でも）範囲は変えない", () => {
  const list = [makeSnippet(1, { position: 0 }), makeSnippet(2, { position: 1, scope: projectScope(5) })];
  assert.deepEqual(
    reduceBy(reduceSnippets, list, { type: "snippet", snippet: makeSnippet(3, { position: -1 }) }).map((s) => s.id),
    [3, 1, 2],
  );
  assert.deepEqual(
    reduceBy(reduceSnippets, list, { type: "snippet_deleted", id: 1 }).map((s) => s.id),
    [2],
  );
  assert.equal(reduceBy(reduceSnippets, list, { type: "project_deleted", id: 5 }), list);
});
