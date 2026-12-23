import assert from "node:assert/strict";
import { test } from "vitest";
import { makeProjectGroup } from "@shared/projects/testing";
import { parseClosedGroups, toggleClosedGroup } from "./closedGroups";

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
