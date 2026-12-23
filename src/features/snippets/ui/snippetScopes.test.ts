import assert from "node:assert/strict";
import { test } from "vitest";
import { allProjectsScope, projectScope } from "@shared/snippets/snippets";
import { filterScopeChoices, liveScope, scopeChoices, scopeLabel, toggleScopeChoice, usedProjectNames, type ScopeProject } from "./snippetScopes";

const project = (id: number, name: string, patch: Partial<ScopeProject> = {}): ScopeProject => ({ id, name, kind: null, archived_at: null, group_id: null, ...patch });
const groups = [
  { id: 21, name: "Pin", position: 1, created_at: "" },
  { id: 22, name: "空", position: 2, created_at: "" },
];
const projects: ScopeProject[] = [
  project(9, "共通", { kind: "common" }),
  project(1, "web", { group_id: 21 }),
  project(2, "api", { group_id: 21 }),
  project(3, "old", { archived_at: "2026-01-01T00:00:00.000Z", group_id: 21 }),
];

test("チェックの一覧: グループ（空のものも。もうないものは出さない）→ 共通 → アーカイブしていないプロジェクト。開いているプロジェクトに印", () => {
  const scope = { all_projects: false, project_ids: [2, 3], project_group_ids: [21, 99] };
  assert.deepEqual(
    scopeChoices(scope, { projects, groups, here: 1 }).map((c) => [c.label, c.checked]),
    [
      ["Pin", true],
      ["空", false],
      ["共通（共通のチャット）", false],
      ["web（このプロジェクト）", false],
      ["api", true],
    ],
  );
  assert.deepEqual(
    filterScopeChoices(scopeChoices(scope, { projects, groups, here: null }), "API").map((c) => c.label),
    ["api"],
  );
});

test("チェックの切り替え: 選んだものだけを足し・外し、見えていないもの（アーカイブしたプロジェクト）は残す", () => {
  const scope = { all_projects: false, project_ids: [3], project_group_ids: [] };
  const added = toggleScopeChoice(toggleScopeChoice(scope, { kind: "project", id: 1 }, true), { kind: "group", id: 21 }, true);
  assert.deepEqual(added, { all_projects: false, project_ids: [3, 1], project_group_ids: [21] });
  assert.deepEqual(toggleScopeChoice(added, { kind: "project", id: 1 }, false), { all_projects: false, project_ids: [3], project_group_ids: [21] });
});

test("一覧のバッジ: すべては「すべて」、ほかはグループ → 共通 → プロジェクトを「・」でつなぎ、開いているものは「このプロジェクト」。何もなければ「使うプロジェクトなし」", () => {
  assert.equal(scopeLabel(allProjectsScope(), { projects, groups, here: 1 }), "すべて");
  assert.equal(scopeLabel({ all_projects: false, project_ids: [2, 9, 1], project_group_ids: [21, 99] }, { projects, groups, here: 1 }), "「Pin」グループ・共通・このプロジェクト・api");
  assert.equal(scopeLabel(projectScope(9), { projects, groups, here: 9 }), "共通");
  assert.equal(scopeLabel(projectScope(3), { projects, groups, here: null }), "old");
  // 一覧にないプロジェクト（ゴミ箱・消した）は出さない
  assert.equal(scopeLabel(projectScope(55), { projects, groups, here: null }), "使うプロジェクトなし");
});

test("いま使うプロジェクト: 選んだプロジェクトとグループから決まる名前（アーカイブは数えない）。すべてなら null", () => {
  assert.equal(usedProjectNames(allProjectsScope(), projects), null);
  assert.deepEqual(usedProjectNames({ all_projects: false, project_ids: [9], project_group_ids: [21] }, projects), ["共通", "web", "api"]);
  assert.deepEqual(usedProjectNames({ all_projects: false, project_ids: [3], project_group_ids: [22] }, projects), []);
});

test("選んだまま消されたグループは、選んでいるものに数えない（プロジェクトは、ゴミ箱のものと見分けられないので残す）", () => {
  assert.deepEqual(liveScope({ all_projects: false, project_ids: [3, 77], project_group_ids: [21, 99] }, groups), { all_projects: false, project_ids: [3, 77], project_group_ids: [21] });
});
