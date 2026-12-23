import assert from "node:assert/strict";
import { test } from "vitest";
import { normalizeTags, orderTags } from "./tags";

test("normalizeTags: 前後の空白・空・重複を除き、最初に出てきた順のまま", () => {
  assert.deepEqual(normalizeTags([" 仕事", "", "プライベート ", "仕事", "  "]), ["仕事", "プライベート"]);
});

test("orderTags: 並べた順に並べ、並べていないタグは後ろに名前順のまま（もうないタグは無視する）", () => {
  assert.deepEqual(orderTags(["仕事", "個人", "趣味"], ["趣味", "消したタグ", "仕事"]), ["趣味", "仕事", "個人"]);
  assert.deepEqual(orderTags(["a", "b"], []), ["a", "b"]);
});
