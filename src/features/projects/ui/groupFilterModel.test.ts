import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_GROUP_LAYOUT } from "@shared/projects/groups";
import { storage } from "./storage";
import { liveGroupFilter, matchesGroupFilter, parseGroupFilter } from "./groupFilterModel";

const layout = { groups: [1, 2].map((id) => ({ id, name: `G${id}`, position: id, created_at: "" })), ungrouped_position: null };

test("グループの絞り込み: もうないグループは無いものとして扱い、グループが 1 つもなければ絞り込まない", () => {
  assert.deepEqual(liveGroupFilter([2, 9, null], layout), [2, null]);
  assert.deepEqual(liveGroupFilter([2, null], EMPTY_GROUP_LAYOUT), []);
});

test("グループの絞り込み: 選んだグループのどれかに入っていれば合う。どこにも入っていないものは No Project Group を選んだときだけ", () => {
  const matching = (selected: (number | null)[]) => [1, 2, 9, null].filter((group_id) => matchesGroupFilter({ group_id }, selected, layout));
  assert.deepEqual(matching([]), [1, 2, 9, null]);
  assert.deepEqual(matching([1]), [1]);
  // もうないグループに入ったままのものは No Project Group として扱う
  assert.deepEqual(matching([2, null]), [2, 9, null]);
});

test("グループの絞り込みの保存: ID と null の並びだけを読む", () => {
  assert.deepEqual(parseGroupFilter([3, null]), [3, null]);
  assert.equal(parseGroupFilter(["仕事"]), undefined);
  assert.equal(parseGroupFilter({}), undefined);
  assert.deepEqual(storage.settings.groupFilter.decode(storage.settings.groupFilter.encode([3, null]) ?? ""), [3, null]);
});
