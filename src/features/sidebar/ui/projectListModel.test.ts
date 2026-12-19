import assert from "node:assert/strict";
import { test } from "vitest";
import { archivedHeadAt, foldTargets, samePinGroup } from "./projectListModel";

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

test("foldTargets: 共通だけのときは、並びから外れた共通の開閉も読む（描くのは共通のページ）", () => {
  const common = { id: 1, kind: "common" as const };
  const alpha = { id: 2, kind: null };
  // 利用者のプロジェクトがあれば、出している並びのまま（共通が要対応で外れても、共通のページは描かない）
  assert.deepEqual(foldTargets([common, alpha], [common, alpha], [alpha]), [alpha]);
  // 共通だけ: 要対応だけ × プロジェクト別で共通に要対応がなく、並びが空でも共通を読む
  assert.deepEqual(foldTargets([common], [common], []), [common]);
  // 並びに共通があれば、そのまま（重ねない）
  const ordered = [common];
  assert.equal(foldTargets([common], [common], ordered), ordered);
  // 共通もなければ並びのまま
  assert.deepEqual(foldTargets([], [], []), []);
});
