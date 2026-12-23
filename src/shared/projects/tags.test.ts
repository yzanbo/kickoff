import assert from "node:assert/strict";
import { test } from "vitest";
import { orderTags } from "./tags";

test("orderTags: 並べた順に並べ、並べていないタグは後ろに名前順のまま（もうないタグは無視する）", () => {
  assert.deepEqual(orderTags(["仕事", "個人", "趣味"], ["趣味", "消したタグ", "仕事"]), ["趣味", "仕事", "個人"]);
  assert.deepEqual(orderTags(["a", "b"], []), ["a", "b"]);
});
