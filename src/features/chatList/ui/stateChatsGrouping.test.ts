import assert from "node:assert/strict";
import { test } from "vitest";
import { groupByProject, stateCountsLabel } from "./stateChatsGrouping";

const projects = [{ id: 3 }, { id: 1 }, { id: 2 }];
const items = [
  { id: "a", project: 1 },
  { id: "b", project: 2 },
  { id: "c", project: 1 },
  { id: "d", project: 9 },
];

test("groupByProject: 渡したプロジェクトの順に分け、中は渡した順のまま", () => {
  const groups = groupByProject(items, (i) => i.project, projects);
  assert.deepEqual(
    groups.map((g) => [g.project.id, g.items.map((i) => i.id)]),
    [
      [1, ["a", "c"]],
      [2, ["b"]],
    ],
  );
});

test("groupByProject: 中のないプロジェクトと、一覧にないプロジェクトのものは出さない", () => {
  assert.deepEqual(groupByProject([], (i: { project: number }) => i.project, projects), []);
  assert.deepEqual(groupByProject([{ project: 9 }], (i) => i.project, projects), []);
});

test("stateCountsLabel: 状態の名前と数を、渡した順に「・」でつなぐ", () => {
  assert.equal(
    stateCountsLabel([
      { label: "作業中", count: 1 },
      { label: "未読", count: 3 },
    ]),
    "作業中 1・未読 3",
  );
  assert.equal(stateCountsLabel([]), "");
});
