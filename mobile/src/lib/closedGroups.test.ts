import assert from "node:assert/strict";
import { test } from "vitest";
import { makeProjectGroup } from "@shared/projects/testing";
import { mergeClosedGroups, parseClosedGroups, toggleClosedGroup } from "./closedGroups";

const layout = { groups: [makeProjectGroup(1), makeProjectGroup(2)], ungrouped_position: null };

test("toggleClosedGroup: 閉じる・開くを逆にし（No Project Group も）、もうないグループの ID は落とす", () => {
  assert.deepEqual(toggleClosedGroup([], 1, layout), [1]);
  assert.deepEqual(toggleClosedGroup([1, null], 1, layout), [null]);
  assert.deepEqual(toggleClosedGroup([7], null, layout), [null]);
});

test("parseClosedGroups: 読めない・形の合わないものは空", () => {
  assert.deepEqual(parseClosedGroups("[1,null]"), [1, null]);
  assert.deepEqual(parseClosedGroups('[1,"a",1.5]'), [1]);
  for (const raw of [null, "", "{", "{}"]) assert.deepEqual(parseClosedGroups(raw), []);
});

test("mergeClosedGroups: 読み終える前に開閉したものは画面のとおりにし、ほかの覚えは残す", () => {
  // 2 を閉じた（1 の覚えは残る）
  assert.deepEqual(mergeClosedGroups([1], [2], [2]), [1, 2]);
  // 開いて見えていた 1 を閉じて、また開いた
  assert.deepEqual(mergeClosedGroups([1, null], [], [1, 1]), [null]);
  // 前にも閉じていた 1 を閉じた（重ねない）
  assert.deepEqual(mergeClosedGroups([1], [1], [1]), [1]);
});
