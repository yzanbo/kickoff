import assert from "node:assert/strict";
import { test } from "vitest";
import { archivedHeadAt, samePinGroup } from "./projectListModel";

const archived = new Set([8, 9]);
const isArchived = (id: number) => archived.has(id);
const list = (...ids: number[]) => ids.map((id) => ({ id }));

test("archivedHeadAt: 絞り込んだ並びの中の、最初のしまったプロジェクトの前", () => {
  assert.equal(archivedHeadAt(list(10, 1, 2, 8, 9), isArchived), 3);
  // 検索でしまっていないものが減っても、しまったものの前に置く（絞り込む前の件数で決めない）
  assert.equal(archivedHeadAt(list(2, 9), isArchived), 1);
  assert.equal(archivedHeadAt(list(8), isArchived), 0);
});

test("archivedHeadAt: しまったものが並びになければ最後", () => {
  assert.equal(archivedHeadAt(list(10, 1, 2), isArchived), 3);
  assert.equal(archivedHeadAt([], isArchived), 0);
});

test("samePinGroup: 固定したものどうし・していないものどうしだけ落とせる（境をまたがない）", () => {
  const projects = [
    { id: 1, pinned: true },
    { id: 2, pinned: true },
    { id: 3, pinned: false },
    { id: 4, pinned: false },
  ];
  assert.equal(samePinGroup(projects, 1, 2), true);
  assert.equal(samePinGroup(projects, 4, 3), true);
  assert.equal(samePinGroup(projects, 3, 2), false);
  assert.equal(samePinGroup(projects, 2, 3), false);
  assert.equal(samePinGroup(projects, 3, 9), false);
});
