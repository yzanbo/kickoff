import assert from "node:assert/strict";
import { test } from "vitest";
import { EMPTY_GROUP_LAYOUT } from "@shared/projects/groups";
import { makeProject, makeProjectGroup } from "@shared/projects/testing";
import { menuPlaces, placeLabel } from "./places";

test("placeLabel: プロジェクトのノート・AI に見せないノート・共通のノート", () => {
  assert.equal(placeLabel({ kind: "notes", project_id: 1 }, "kickoff"), "kickoff のノート");
  assert.equal(placeLabel({ kind: "hidden", project_id: 1 }, "kickoff"), "kickoff の AI に見せないノート");
  assert.equal(placeLabel({ kind: "common" }, ""), "共通のノート");
});

const projects = [
  makeProject(1, { name: "alpha", position: 2 }),
  makeProject(2, { name: "beta", position: 1 }),
  makeProject(3, { name: "old", archived_at: "2026-12-01T00:00:00.000Z" }),
  makeProject(4, { name: "共通", kind: "common" }),
];
const view = (places: ReturnType<typeof menuPlaces>) => places.map((p) => `${p.key} ${p.label}`);

test("menuPlaces: 前回がなければ共通のノートを先頭に、プロジェクトはサイドバーの順（アーカイブと共通のプロジェクトは出さない）", () => {
  assert.deepEqual(view(menuPlaces({ projects, groups: EMPTY_GROUP_LAYOUT, common: true, last: null })), ["common 共通のノート", "notes:2 beta のノート", "notes:1 alpha のノート"]);
  assert.deepEqual(view(menuPlaces({ projects, groups: EMPTY_GROUP_LAYOUT, common: false, last: null })), ["notes:2 beta のノート", "notes:1 alpha のノート"]);
});

test("menuPlaces: プロジェクトのグループがあれば、サイドバーと同じく見出しの順に並べる", () => {
  const groups = { groups: [makeProjectGroup(1), makeProjectGroup(2)], ungrouped_position: null };
  const grouped = [makeProject(1, { name: "alpha", group_id: 2 }), makeProject(2, { name: "beta" }), makeProject(3, { name: "gamma", group_id: 1 })];
  assert.deepEqual(view(menuPlaces({ projects: grouped, groups, common: false, last: null })), ["notes:3 gamma のノート", "notes:1 alpha のノート", "notes:2 beta のノート"]);
});

test("menuPlaces: 前回の置き場所を先頭に出す。AI に見せない欄・アーカイブしたプロジェクトが前回なら並びは変えない", () => {
  assert.deepEqual(view(menuPlaces({ projects, groups: EMPTY_GROUP_LAYOUT, common: true, last: { kind: "notes", project_id: 1 } })), ["notes:1 alpha のノート", "common 共通のノート", "notes:2 beta のノート"]);
  assert.deepEqual(view(menuPlaces({ projects, groups: EMPTY_GROUP_LAYOUT, common: true, last: { kind: "hidden", project_id: 1 } })), ["common 共通のノート", "notes:2 beta のノート", "notes:1 alpha のノート"]);
  assert.deepEqual(view(menuPlaces({ projects, groups: EMPTY_GROUP_LAYOUT, common: true, last: { kind: "notes", project_id: 3 } }))[0], "common 共通のノート");
});
